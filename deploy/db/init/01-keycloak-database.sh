#!/bin/bash
set -euo pipefail

# The official PostgreSQL image runs this script only when the data volume is
# initialized. Keep it idempotent so a fresh deployment and a controlled
# re-run behave safely.
if ! psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -tAc "SELECT 1 FROM pg_database WHERE datname = 'keycloak'" | grep -q 1; then
  createdb --username "$POSTGRES_USER" keycloak
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname keycloak \
  -c "GRANT ALL PRIVILEGES ON DATABASE keycloak TO \"$POSTGRES_USER\";"
