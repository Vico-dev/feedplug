#!/bin/bash
set -euo pipefail

case "${1:-}" in
  --build-only|--deploy|--standard) MODE="$1" ;;
  *) echo "Usage: $0 --build-only | --deploy | --standard" >&2; exit 2 ;;
esac
if [[ "$#" -ne 1 ]]; then
  echo 'Un seul mode de déploiement est accepté.' >&2
  exit 2
fi

: "${PROJECT_ID:?Indiquez le projet GCP cible.}"
REGION="${REGION:-europe-west1}"
SOURCE_REF="${SOURCE_REF:-HEAD}"
SERVICE="${SERVICE:-}"
if [[ "$MODE" == --deploy && -z "$SERVICE" ]]; then
  echo 'Indiquez le service Cloud Run existant avec SERVICE.' >&2
  exit 2
fi
if [[ "$MODE" == --standard ]]; then
  if [[ "$PROJECT_ID" != feedplug-prod || "$REGION" != europe-west1 ]]; then
    echo 'La chaîne standard est réservée à feedplug-prod en europe-west1.' >&2
    exit 2
  fi
  IMAGE_REPOSITORY="gcr.io/$PROJECT_ID"
  SERVICE=feedplug-backend-marketing
else
  : "${IMAGE_REPOSITORY:?Indiquez le dépôt Artifact Registry du projet cible.}"
  if [[ ! "$IMAGE_REPOSITORY" =~ ^[a-z0-9-]+-docker\.pkg\.dev/([a-z0-9-]+)/[a-z0-9-]+$ || "${BASH_REMATCH[1]}" != "$PROJECT_ID" ]]; then
    echo 'Le dépôt Artifact Registry doit appartenir au projet cible.' >&2
    exit 2
  fi
fi
if [[ -n "${GCS_SOURCE_STAGING_DIR:-}" && ! "$GCS_SOURCE_STAGING_DIR" =~ ^gs://[a-z0-9._-]+(/[a-zA-Z0-9._/-]+)?$ ]]; then
  echo 'Chemin de dépôt des sources Cloud Build invalide.' >&2
  exit 2
fi

if command -v gcloud >/dev/null 2>&1; then
  GCLOUD=gcloud
elif [[ -x "$HOME/google-cloud-sdk/bin/gcloud" ]]; then
  GCLOUD="$HOME/google-cloud-sdk/bin/gcloud"
else
  echo 'gcloud introuvable.' >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel)"
SOURCE_COMMIT="$(git -C "$REPO_ROOT" rev-parse --verify --end-of-options "${SOURCE_REF}^{commit}")"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/feedplug-backend-build.XXXXXX")"
trap 'rm -rf -- "$WORK_DIR"' EXIT
BUILD_DIR="$WORK_DIR/context"
mkdir -p "$BUILD_DIR"

git -C "$REPO_ROOT" ls-tree -r -z "$SOURCE_COMMIT" -- backend-marketing > "$WORK_DIR/tree"
files=()
shopt -s nocasematch
while IFS=$'\t' read -r -d '' metadata file; do
  relative="${file#backend-marketing/}"
  case "/$relative" in
    */.*|*/config.local.*|*/service.json|*/current-env.*|*/service-account*|*/service_account*|*/credentials*|*/secrets*|*/private-key*) continue ;;
  esac
  case "$relative" in
    Dockerfile|package.json|package-lock.json|instrument.js|server-minimal.js) ;;
    ai/*|config/*|data/*|domains/*|email/*|enrichment/*|ingestion/*|lib/*|optimization/*|performance/*|prisma/*|routes/*|rules/*|scoring/*|scripts/*|utils/*)
      case "$relative" in
        *.js|*.json|*.prisma|*.sh|*.sql|*.txt) ;;
        *) continue ;;
      esac
      ;;
    *) continue ;;
  esac
  if [[ ! "$metadata" =~ ^100(644|755)[[:space:]]blob[[:space:]] || ! "$relative" =~ ^[a-zA-Z0-9._/-]+$ ]]; then
    echo "Entrée non régulière ou nom non autorisé dans le contexte : $relative" >&2
    exit 1
  fi
  files+=("$file")
done < "$WORK_DIR/tree"
shopt -u nocasematch

if [[ "${#files[@]}" -eq 0 ]]; then
  echo 'Le commit ne contient aucun fichier backend à construire.' >&2
  exit 1
fi
git -C "$REPO_ROOT" archive --format=tar "$SOURCE_COMMIT" "${files[@]}" | tar -xf - -C "$BUILD_DIR" --strip-components=1
node --check "$BUILD_DIR/server-minimal.js"

cat > "$BUILD_DIR/.gcloudignore" <<'EOF'
.gcloudignore
.env*
config.local.*
service.json
current-env.*
service-account*
service_account*
credentials*
secrets*
private-key*
*.pem
*.key
*.p12
*.pfx
*.tfstate*
EOF
cp "$BUILD_DIR/.gcloudignore" "$BUILD_DIR/.dockerignore"
cat >> "$BUILD_DIR/.dockerignore" <<'EOF'
.dockerignore
**/.env*
**/config.local.*
**/service.json
**/current-env.*
**/service-account*
**/service_account*
**/credentials*
**/secrets*
**/private-key*
**/*.pem
**/*.key
**/*.p12
**/*.pfx
**/*.tfstate*
EOF

IMAGE="$IMAGE_REPOSITORY/${SERVICE:-feedplug-backend-marketing}:${SOURCE_COMMIT:0:12}-$(date -u +%Y%m%d%H%M%S)-${WORK_DIR##*.}"
BUILD_ARGS=(builds submit "$BUILD_DIR" --project="$PROJECT_ID" --region="$REGION" --quiet)
BUILD_SERVICE_ACCOUNT="${BUILD_SERVICE_ACCOUNT:-}"
if [[ "$PROJECT_ID" == feedplug-prod ]]; then
  BUILD_SERVICE_ACCOUNT="${BUILD_SERVICE_ACCOUNT:-feedplug-build-publisher@feedplug-prod.iam.gserviceaccount.com}"
fi

if [[ -n "$BUILD_SERVICE_ACCOUNT" ]]; then
  if [[ ! "$BUILD_SERVICE_ACCOUNT" =~ ^[a-z][a-z0-9-]+@"$PROJECT_ID"\.iam\.gserviceaccount\.com$ ]]; then
    echo 'Le compte Cloud Build doit appartenir au projet cible.' >&2
    exit 2
  fi
  BUILD_CONFIG="$WORK_DIR/build.json"
  node -e '
    const image = process.argv[1];
    const config = {
      steps: [{ name: "gcr.io/cloud-builders/docker", args: ["build", "-t", image, "."] }],
      images: [image],
      options: { logging: "CLOUD_LOGGING_ONLY" },
    };
    process.stdout.write(JSON.stringify(config));
  ' "$IMAGE" > "$BUILD_CONFIG"
  BUILD_ARGS+=(--config="$BUILD_CONFIG" --service-account="projects/$PROJECT_ID/serviceAccounts/$BUILD_SERVICE_ACCOUNT")
else
  BUILD_ARGS+=(--tag="$IMAGE")
fi
if [[ -n "${GCS_SOURCE_STAGING_DIR:-}" ]]; then
  BUILD_ARGS+=(--gcs-source-staging-dir="$GCS_SOURCE_STAGING_DIR")
fi
echo "Cloud Build : $SOURCE_COMMIT (${#files[@]} fichiers versionnés) dans $PROJECT_ID."
"$GCLOUD" "${BUILD_ARGS[@]}"
echo "Image construite : $IMAGE"

if [[ "$MODE" != --build-only ]]; then
  DEPLOY_ARGS=(run services update "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --no-traffic --quiet)
  if [[ "$MODE" == --deploy && -n "${CONTAINER:-}" ]]; then
    DEPLOY_ARGS+=(--container="$CONTAINER")
  fi
  "$GCLOUD" "${DEPLOY_ARGS[@]}" --image="$IMAGE"
  echo 'Révision créée sans trafic. Validez-la avant toute promotion explicite.'
fi
