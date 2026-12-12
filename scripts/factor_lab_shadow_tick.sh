#!/usr/bin/env bash
# Disabled operational entry point. Run only on a reviewed research executor.
set -euo pipefail

root="${1:?provide the dedicated Factor Lab research directory}"
root="$(cd "$root" && pwd)"
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
shift
test -f "$root/campaign.json"
cd "$repo"
exec flock -n -E 0 "$root/.tick.lock" python3 -m factor_lab.shadow_collection tick --root "$root" --write "$@"
