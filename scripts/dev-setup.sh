#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DUMP_FILE="${DUMP_FILE:-$ROOT_DIR/../dumps/hmg_latest.sql}"

cd "$ROOT_DIR"

if [ ! -f .env ]; then
  cp .env.local.example .env
  echo "[dev-setup] Criado .env a partir de .env.local.example (NODE_ENV=local, Z_API bloqueada)"
fi

echo "[dev-setup] Subindo Postgres + Floci + floci-init..."
docker compose up -d

echo "[dev-setup] Aguardando Postgres ficar saudável..."
until docker exec tpe-api-postgres pg_isready -U tpe -d tpedigital >/dev/null 2>&1; do
  sleep 1
done

if [ -f "$DUMP_FILE" ]; then
  echo "[dev-setup] Restaurando dump HMG ($DUMP_FILE)..."
  docker exec -e PGPASSWORD=devpass tpe-api-postgres \
    psql -U tpe -d tpedigital -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
  docker exec -i -e PGPASSWORD=devpass tpe-api-postgres \
    psql -U tpe -d tpedigital -v ON_ERROR_STOP=1 < "$DUMP_FILE" >/dev/null
  echo "[dev-setup] Dump HMG restaurado com sucesso."
else
  echo "[dev-setup] Aviso: dump não encontrado em $DUMP_FILE (pulando restore)."
fi

npx prisma generate
echo "[dev-setup] Ambiente local pronto! Rode 'npm start' para iniciar o serverless-offline."
