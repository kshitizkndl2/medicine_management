# Arogya Pharmacy

A simple single-store pharmacy web application built with FastAPI, async SQLAlchemy, React, TypeScript, Tailwind CSS, React Query, and Redux Toolkit.

## Workflow

- Admin creates, edits, and safely deletes medicines and purchased batches.
- Admin records sales directly; FEFO automatically uses the earliest-expiring released batches.
- Every sale requires customer name, phone and address, supports a discount amount, and records the seller, payment method, subtotal, discount, total, medicines, quantities, exact batches, cost, and profit.
- Admin can view the inventory activity log and see who performed historical changes.
- Purchase and sales histories are automatically divided into numbered lists of 90 records. Sales lists show both revenue and profit totals, plus overall revenue and profit.
- There is no doctor, prescription, purchase approval, expected-delivery, GRN, or receive-stock workflow.

## Run locally

### Recommended: one Conda environment for backend and frontend

From the project root:

```bash
conda env create -f environment.yml
conda activate medicine-management
npm install --prefix frontend
```

The environment contains Python 3.12, backend Python dependencies, Node.js 22,
and npm. The frontend libraries remain locked by `frontend/package-lock.json`.

Open two terminal windows and activate the environment in both.

Backend:

```bash
conda activate medicine-management
cd backend
uvicorn app.main:app --reload
```

Frontend:

```bash
conda activate medicine-management
cd frontend
npm run dev
```

### Alternative: Python virtual environment

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
uvicorn app.main:app --reload
```

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. API documentation is at http://127.0.0.1:8000/docs.

## Demo account

| Role | Username | Password | Main access |
|---|---|---|---|
| Admin | `admin` | `Admin123!` | Complete inventory, purchasing, sales, and audit access |

The demo account is created only when `AUTO_SEED=true`. Production disables seeding and uses
the interactive administrator bootstrap command described in the AWS deployment guide.

## PostgreSQL deployment

```bash
JWT_SECRET='replace-with-at-least-32-random-characters' docker compose up --build
```

Open http://localhost:8080. PostgreSQL is required for real concurrent selling because SQLite does not provide the row-locking behavior used by the FEFO sale transaction.

## AWS production deployment

The production stack uses PostgreSQL, FastAPI, the compiled React application, Nginx, and
Caddy automatic HTTPS. Follow [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md). Do not run
the local `docker-compose.yml` on the AWS server.
