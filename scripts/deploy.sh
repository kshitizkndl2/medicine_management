#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$PROJECT_DIR/.env.production"
COMPOSE_FILE="$PROJECT_DIR/compose.production.yml"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE. Copy .env.production.example and replace every placeholder." >&2
  exit 1
fi

if grep -Eq 'REPLACE_WITH_|replace-with-' "$ENV_FILE"; then
  echo "Deployment stopped: .env.production still contains placeholder values." >&2
  exit 1
fi

if git -C "$PROJECT_DIR" ls-files --error-unmatch .env.production >/dev/null 2>&1; then
  echo "Deployment stopped: .env.production must never be tracked by Git." >&2
  exit 1
fi

cd "$PROJECT_DIR"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" config --quiet

if docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" \
  ps --services --status running | grep -qx db; then
  "$PROJECT_DIR/scripts/backup-postgres.sh"
fi

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" pull db caddy
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" build --pull
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" \
  up -d --wait --wait-timeout 120 db
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" \
  run --rm --no-deps backend alembic upgrade head
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --remove-orphans
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps

echo "Deployment started. Check readiness with:"
echo "docker compose --env-file .env.production -f compose.production.yml ps"
