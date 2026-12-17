#!/usr/bin/env bash
# All listeners bind to loopback, and this disposable Auth server delivers
# only to the local SMTP fixture. Never put production settings in this file.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
: "${PF_POSTGRES_NATIVE:?Set to a directory with local PostgreSQL bin/ and lib/}"
: "${PF_GOTRUE_BINARY:?Set to the absolute path of the Supabase Auth binary}"
: "${PF_GOTRUE_MIGRATIONS:?Set to its matching migrations directory}"
tmp="$(mktemp -d)"
export PATH="$PF_POSTGRES_NATIVE/bin:$PATH" LD_LIBRARY_PATH="$PF_POSTGRES_NATIVE/lib"
unset PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD PGSERVICE
cd "$tmp"
cleanup() {
  [[ -z "${auth_pid:-}" ]] || kill "$auth_pid" 2>/dev/null || true
  [[ -z "${mail_pid:-}" ]] || kill "$mail_pid" 2>/dev/null || true
  pg_ctl -D "$tmp/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
initdb -D "$tmp/data" --auth=trust --username=fixture -N --locale=C -E UTF8 >/dev/null
pg_ctl -D "$tmp/data" -o "-h 127.0.0.1 -p 15432 -c unix_socket_directories=" -l "$tmp/db.log" -w start >/dev/null
if command -v psql >/dev/null; then
  psql 'postgres://fixture@127.0.0.1:15432/postgres?sslmode=disable' -c 'CREATE ROLE postgres; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA IF NOT EXISTS auth' >/dev/null
else
  : "${PF_POSTGRES_CLIENT_MODULE:?Set to the installed pg module when psql is unavailable}"
  node --input-type=commonjs - "$PF_POSTGRES_CLIENT_MODULE" <<'JS'
const {Client} = require(process.argv[2]);
const client = new Client({host:"127.0.0.1",port:15432,user:"fixture",database:"postgres"});
(async () => {
  await client.connect();
  try { await client.query("CREATE ROLE postgres; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA IF NOT EXISTS auth"); }
  finally { await client.end(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
JS
fi
export PF_RESET_EMAIL_TEMPLATE="$root/site-auth/password-recovery/email-template.html"
python3 "$here/relay.py" > smtp.log 2>&1 & mail_pid=$!
export GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=18100 API_EXTERNAL_URL=http://127.0.0.1:18100
export GOTRUE_SITE_URL=https://prayerandfire.org GOTRUE_DB_DRIVER=postgres GOTRUE_DB_NAMESPACE=auth
export GOTRUE_DB_DATABASE_URL='postgres://fixture@127.0.0.1:15432/postgres?sslmode=disable&search_path=auth'
export GOTRUE_DB_MIGRATIONS_PATH="$PF_GOTRUE_MIGRATIONS"
export GOTRUE_JWT_SECRET='only-for-isolated-local-recovery-fixture-not-for-production' GOTRUE_JWT_AUD=authenticated
export GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true
export GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=11025 GOTRUE_SMTP_ADMIN_EMAIL=fixture@example.invalid GOTRUE_SMTP_MAX_FREQUENCY=1ns
export GOTRUE_MAILER_TEMPLATES_RECOVERY=http://127.0.0.1:18101/recovery.html
"$PF_GOTRUE_BINARY" migrate > auth.log 2>&1 || { tail -8 auth.log >&2; exit 1; }
"$PF_GOTRUE_BINARY" serve >> auth.log 2>&1 & auth_pid=$!
for ((i=0;i<150;i++)); do
  if curl --noproxy '*' -fsS --max-time 1 http://127.0.0.1:18100/health >/dev/null 2>&1; then
    node "$root/scripts/package-password-recovery.mjs" "$tmp/site"
    export PF_ISOLATED_AUTH=http://127.0.0.1:18100 PF_RECOVERY_SITE="$tmp/site/reset-password" PF_SMTP_MESSAGE="$tmp/mail.eml"
    node --test "$root/tests/password-recovery-isolated-browser.mjs"
    exit
  fi
  kill -0 "$auth_pid" 2>/dev/null || break
  sleep .1
done
echo "Isolated Auth did not become healthy" >&2
exit 1
