#!/bin/sh
set -eu

: "${ANALYTICS_DB_PASSWORD:?ANALYTICS_DB_PASSWORD es obligatorio}"

psql --username "$POSTGRES_USER" --dbname urls_db \
  --set=ON_ERROR_STOP=1 \
  --set=analytics_password="$ANALYTICS_DB_PASSWORD" \
  --set=postgres_user="$POSTGRES_USER" <<'SQL'
SELECT format('CREATE ROLE analytics_reader LOGIN PASSWORD %L', :'analytics_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'analytics_reader')
\gexec

ALTER ROLE analytics_reader LOGIN PASSWORD :'analytics_password';
GRANT CONNECT ON DATABASE urls_db TO analytics_reader;
GRANT USAGE ON SCHEMA public TO analytics_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO analytics_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE :"postgres_user" IN SCHEMA public
  GRANT SELECT ON TABLES TO analytics_reader;
SQL
