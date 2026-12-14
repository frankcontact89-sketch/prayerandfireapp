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
docker_disk_mib="$(df -Pm /var/lib/docker | awk 'NR==2{print $4}')"
echo "Staging resources: ${cores} cores; RAM ${ram_mib} MiB; free disk ${disk_mib} MiB; Docker disk ${docker_disk_mib} MiB"
# The isolated CLI fixture used 5,210,181,632 additional bytes on CI
# (run 49284362130; images reported 7.122 GB across the Docker cache).
# Require at least 20 GiB free for fresh pulls, unpacking and temporary data.
# This is NOT approval to run the full self-hosted deployment.
[[ "$cores" -ge 4 && "$ram_mib" -ge 12288 && "$disk_mib" -ge 20480 && "$docker_disk_mib" -ge 20480 ]] || {
  printf '%s\n' 'Insufficient headroom for the measured reduced QA stack.' >&2
  exit 1
}
docker version --format 'Docker engine {{.Server.Version}}'
docker compose version
printf '%s\n' 'Private Codespace preflight complete. No ports forwarded; no stack or APNs started.'
