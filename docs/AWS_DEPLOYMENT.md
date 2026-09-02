# AWS deployment guide

This guide deploys the application to one Ubuntu EC2 instance. PostgreSQL is reachable only
from the server itself, FastAPI and Nginx stay inside Docker networks, and Caddy is the only
public entry point on ports 80 and 443.

## 1. Before deployment

- Keep inbound EC2 security-group rules limited to SSH 22 from your IP and HTTP/HTTPS
  80/443 from the Internet.
- Do not open ports 5432, 8000, 8080, or 5173.
- Allocate an Elastic IP before connecting the production domain. A normal EC2 public IP can
  change after stopping and starting the instance.
- Keep the `.pem` SSH key on the administrator's computer only.

## 2. Install and verify Docker

Install Docker Engine and its Compose plugin from Docker's official Ubuntu repository. Verify:

```bash
docker --version
docker compose version
docker run --rm hello-world
```

## 3. Clone the approved code

For a small instance, a 2 GiB swap file is recommended so Docker image builds are less likely
to fail when RAM is temporarily exhausted. Run this once:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

After testing, committing, and pushing the deployment files from the development computer:

```bash
sudo mkdir -p /srv/medicine_management
sudo chown ubuntu:ubuntu /srv/medicine_management
git clone --branch main https://github.com/kshitizkndl2/medicine_management.git /srv/medicine_management
cd /srv/medicine_management
```

For later deployments, use `git pull --ff-only` after making a verified PostgreSQL backup.

## 4. Create server-only secrets

```bash
cp .env.production.example .env.production
openssl rand -hex 32
openssl rand -hex 32
nano .env.production
chmod 600 .env.production
```

Use the first generated value for `POSTGRES_PASSWORD` and the second for `JWT_SECRET`.
Generate them independently. Do not reuse either value and do not add `.env.production` to Git.

For the final HTTPS deployment, keep these forms:

```dotenv
APP_ENV=production
SITE_ADDRESS=medicinemnmt.com.np
CORS_ORIGINS=https://medicinemnmt.com.np
ALLOWED_HOSTS=medicinemnmt.com.np,localhost,127.0.0.1
COOKIE_SECURE=true
API_DOCS_ENABLED=false
```

Replace `ACME_EMAIL` with the real administrator email address. Do not put square brackets,
Markdown links, quotes, or trailing spaces around URLs.

For a temporary IP-only smoke test before DNS is ready, use:

```dotenv
APP_ENV=staging
SITE_ADDRESS=http://YOUR_ELASTIC_OR_PUBLIC_IP
CORS_ORIGINS=http://YOUR_ELASTIC_OR_PUBLIC_IP
ALLOWED_HOSTS=YOUR_ELASTIC_OR_PUBLIC_IP,localhost,127.0.0.1
COOKIE_SECURE=false
API_DOCS_ENABLED=false
```

Return to the production values before storing real pharmacy or customer data.

## 5. Start the application

```bash
chmod +x scripts/deploy.sh scripts/backup-postgres.sh
./scripts/deploy.sh
```

The first startup creates the PostgreSQL schema through Alembic but creates no demo account or
demo medicine. Check container status:

```bash
docker compose --env-file .env.production -f compose.production.yml ps
docker compose --env-file .env.production -f compose.production.yml logs --tail=100
```

All four services (`db`, `backend`, `web`, and `caddy`) should be running. The first certificate
request can take a short time after DNS begins pointing to the server.

## 6. Create the first administrator

Run the interactive command once:

```bash
docker compose --env-file .env.production -f compose.production.yml \
  exec backend python -m app.cli.create_admin
```

Enter a unique username, the administrator's real name, and a password of at least 12
characters. The password is hidden while it is entered and is stored only as an Argon2 hash.
The command refuses to replace an existing administrator.

If a restored database contains the old demonstration administrator, reset its password and
revoke all existing sessions before opening the website to the Internet:

```bash
docker compose --env-file .env.production -f compose.production.yml \
  exec backend python -m app.cli.reset_admin_password
```

## 7. Connect the domain

At the DNS provider, create an `A` record for `@` pointing to the Elastic IP. Begin with DNS-only
mode while confirming Caddy can obtain a certificate. Browse to
`https://medicinemnmt.com.np/health/ready`; it should return `{"status":"ready"}`.

After HTTPS works, sign in and test medicine creation, a purchased batch, a sale, stock changes,
sale deletion, history exports, and the activity log using non-real test data.

## 8. Backups

Create and verify a PostgreSQL custom-format backup:

```bash
cd /srv/medicine_management
./scripts/backup-postgres.sh
```

Backups are written to `/srv/medicine_management/backups`, are excluded from Git, and older
files are pruned according to `BACKUP_RETENTION_DAYS`. A backup on the same EC2 disk is not an
off-site backup. Regularly copy it to an encrypted S3 bucket or an administrator-controlled
computer.

Live PostgreSQL data is stored in the Docker named volume `arogya-pharmacy_postgres_data`,
which resides on the EC2 instance's root EBS disk. It survives container replacement, a normal
`docker compose down`, and server reboots. It does not protect against accidental volume
deletion, EBS failure, or EC2 termination, so encrypted EBS snapshots and off-site PostgreSQL
backups are still required.

To schedule a daily backup at midnight Nepal time (18:15 UTC), run `crontab -e` and add:

```cron
15 18 * * * /srv/medicine_management/scripts/backup-postgres.sh >> /srv/medicine_management/backup.log 2>&1
```

The backup log is excluded from Git. Test restoring a backup into a separate database before
depending on it. Restoring over the live database is destructive and must never be the first
response to a deployment problem.

## 9. Inspect PostgreSQL securely

The production Compose file binds PostgreSQL only to the EC2 loopback interface. From the Mac,
open an SSH tunnel and keep that terminal running:

```bash
ssh -i ~/Documents/medicine-management.pem -N \
  -L 5433:127.0.0.1:5432 ubuntu@YOUR_ELASTIC_OR_PUBLIC_IP
```

In pgAdmin use host `127.0.0.1`, port `5433`, the database and username from
`.env.production`, and the production PostgreSQL password. Do not add a public port 5432 rule.

## 10. Safe updates and rollback

The deployment script automatically creates a verified backup when the database container is
already running. Then it updates images, rebuilds the application, runs forward-only Alembic
migrations, and restarts services.

```bash
cd /srv/medicine_management
git pull --ff-only
./scripts/deploy.sh
```

If new application code fails, return Git to the previously tested commit and run the deployment
script again. Database migrations must remain backward compatible during rollback. Do not run
`docker compose down -v`: the `-v` option deletes the PostgreSQL volume. A normal
`docker compose down` or server restart preserves it.

## 11. Ongoing production operations

- Create an AWS Budget alert before entering real data.
- Create CloudWatch alarms for EC2 status-check failures and sustained high CPU.
- Check disk usage with `df -h`; a full disk can stop PostgreSQL.
- Install Ubuntu security updates regularly and reboot during a planned maintenance window.
- Review container health and logs after every deployment.
- Perform a restore drill into a separate test database at regular intervals. A backup is not
  proven until it has been restored successfully.
