#!/usr/bin/env bash
# Prepare (never start) upstream Supabase in an isolated work area. No production env files.
set -euo pipefail
umask 077
readonly pin=b7097ee85974df355ee66a638ef776ee61a53940
readonly root="${1:?Pass a new private staging directory}"
readonly origin="${2:?Pass the private https origin}"
case "$origin" in
  https://*.ts.net) ;;
  *) echo 'Expected a tailnet-only HTTPS name'; exit 1 ;;
esac
[[ "$origin" =~ ^https://[a-zA-Z0-9.-]+[.]ts[.]net$ ]] || exit 1
case "$root" in
  /workspaces/.pf-staging)
    [[ "${CODESPACES:-}" == true && "$(git branch --show-current)" == qa/staging-codespaces ]] || exit 1 ;;
  "${RUNNER_TEMP:-/not-a-runner}/pf-prepare")
    [[ "${GITHUB_ACTIONS:-}" == true ]] || exit 1 ;;
  *) echo 'Refusing to prepare outside disposable QA or its private Codespace'; exit 1 ;;
esac
test ! -e "$root"
mkdir -m 700 "$root"
git init -q "$root/upstream"
git -C "$root/upstream" remote add origin https://github.com/supabase/supabase.git
git -C "$root/upstream" config remote.origin.promisor true
git -C "$root/upstream" config remote.origin.partialclonefilter blob:none
git -C "$root/upstream" sparse-checkout set docker
git -C "$root/upstream" fetch --quiet --depth=1 --filter=blob:none origin "$pin"
git -C "$root/upstream" checkout --quiet --detach FETCH_HEAD
test "$(git -C "$root/upstream" rev-parse HEAD)" = "$pin"
cp -a "$root/upstream/docker" "$root/backend"
cd "$root/backend"
cp .env.example .env
chmod 600 .env
# This official helper prints secrets by default. Never expose its raw stdout or stderr.
if ! sh utils/generate-keys.sh --update-env >/dev/null 2>&1; then
  echo 'Local key generation failed; no service started'; exit 1
fi
rm -f -- .env.old
python3 - "$origin" <<'PY'
from pathlib import Path
import sys
origin = sys.argv[1]
env = Path('.env')
values = {
  'SUPABASE_PUBLIC_URL': origin,
  'API_EXTERNAL_URL': origin + '/auth/v1',
  'SITE_URL': origin,
  'ADDITIONAL_REDIRECT_URLS': '',
  'DISABLE_SIGNUP': 'true',
  'ENABLE_ANONYMOUS_USERS': 'false',
  'ENABLE_EMAIL_SIGNUP': 'true',  # password login works; signup remains disabled above
  'SMTP_HOST': '127.0.0.1',
  'FUNCTIONS_VERIFY_JWT': 'true',
}
lines = env.read_text().splitlines()
for key, val in values.items():
    prefix = key + '='
    matches = [i for i, line in enumerate(lines) if line.startswith(prefix)]
    if len(matches) > 1:
        raise SystemExit('Ambiguous upstream setting ' + key)
    if matches:
        lines[matches[0]] = prefix + val
    else:
        lines.append(prefix + val)
env.write_text('\n'.join(lines)+'\n')
cfg = Path('docker-compose.yml')
raw = cfg.read_text()
default_port = '      - ${API_GW_HTTP_PORT:-${KONG_HTTP_PORT:-8000}}:8000/tcp'
if raw.count(default_port) != 1: raise SystemExit('Unknown gateway port configuration')
cfg.write_text(raw.replace(default_port, '      - "127.0.0.1:18000:8000/tcp"'))
PY
# Read the resolved object internally; do not print it, as it contains private keys.
docker compose --project-name pf-staging config --format json | python3 -c '
import json, sys
s = json.load(sys.stdin)["services"]
use = ["db", "api-gw", "auth", "rest", "realtime", "storage", "imgproxy", "functions"]
for name in use:
    svc = s[name]
    ports = svc.get("ports", [])
    deps = set(svc.get("depends_on", {})) - set(use)
    assert not deps, f"Unexpected dependency: {name}"
    assert (len(ports)==1 and ports[0]["host_ip"]=="127.0.0.1" and str(ports[0]["published"])=="18000") if name=="api-gw" else not ports, name
a=s["auth"]["environment"]
assert a["GOTRUE_DISABLE_SIGNUP"] == "true"
assert a["GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED"] == "false"
assert len(a["GOTRUE_JWT_SECRET"]) >= 32 and not a["GOTRUE_JWT_SECRET"].startswith("your-")
assert s["functions"]["environment"]["VERIFY_JWT"] == "true"
print("Isolated compose and fresh signing credentials validated. No services started.")
'
