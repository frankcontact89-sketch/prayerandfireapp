#!/usr/bin/env bash
set -euo pipefail

if [[ "${CODESPACES:-false}" != "true" ]]; then
  printf '%s\n' 'Refusing to run outside the isolated Codespace.' >&2
  exit 1
fi
if [[ "$(git branch --show-current)" != "qa/staging-codespaces" ]]; then
  printf '%s\n' 'Refusing to run on a production or unrelated branch.' >&2
  exit 1
fi

ram_mib="$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo)"
disk_mib="$(df -Pm . | awk 'NR==2{print $4}')"
cores="$(getconf _NPROCESSORS_ONLN)"
echo "Staging resources: ${cores} cores; RAM ${ram_mib} MiB; free disk ${disk_mib} MiB"
[[ "$ram_mib" -ge 8192 && "$disk_mib" -ge 40960 ]] || {
  printf '%s\n' 'Insufficient headroom for the full isolated stack.' >&2
  exit 1
}
docker version --format 'Docker engine {{.Server.Version}}'
docker compose version
printf '%s\n' 'Private Codespace preflight complete. No ports forwarded; no stack or APNs started.'
