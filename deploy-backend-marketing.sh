#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ "$#" -ne 0 ]]; then
  echo 'Usage : SOURCE_REF=<commit> ./deploy-backend-marketing.sh' >&2
  exit 2
fi

export PROJECT_ID=feedplug-prod REGION=europe-west1
exec bash backend-marketing/scripts/deploy-isolated-backend.sh --standard
