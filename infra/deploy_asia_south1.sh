#!/usr/bin/env bash
# Keyless Cloud Build + immutable sha256 digest deploy to GCP Cloud Run (asia-south1).
# Uses authenticated ADC / OIDC WIF session — zero service account JSON keys.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-geminisprints26pnq-4819}"
REGION="${REGION:-asia-south1}"
AI_REGION="${AI_REGION:-global}"
REPO="${REPO:-mama-repo}"
IMAGE_NAME="${IMAGE_NAME:-mama-api}"
SECRET_NAME="${SECRET_NAME:-gemini-api-key}"
PII_SECRET_NAME="${PII_SECRET_NAME:-mama-pii-key}"
COOKIE_SECRET_NAME="${COOKIE_SECRET_NAME:-mama-cookie-secret}"
ASSETS_BUCKET="${ASSETS_BUCKET:-mama-assets-${PROJECT_ID}}"
STATE_BUCKET="${STATE_BUCKET:-mama-state-${PROJECT_ID}}"
BUILDER_PRINCIPALS="${BUILDER_PRINCIPALS:-devstar4819@gcplab.me}"

API_RUNTIME_SA="${API_RUNTIME_SA:-mama-api-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
WORKER_RUNTIME_SA="${WORKER_RUNTIME_SA:-mama-worker-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
PARENT_AGENT_RUNTIME_SA="${PARENT_AGENT_RUNTIME_SA:-mama-parent-agent-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
GATEWAY_INVOKER_SA="${GATEWAY_INVOKER_SA:-mama-gateway-invoker@${PROJECT_ID}.iam.gserviceaccount.com}"
APPLY_LIFECYCLE="${APPLY_LIFECYCLE:-false}"

if [[ -z "${TAG:-}" ]]; then
  if TAG="$(git rev-parse --short HEAD 2>/dev/null)" && [[ -n "${TAG}" ]]; then
    :
  else
    TAG="$(date -u +%Y%m%d-%H%M%S)"
  fi
fi

IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${IMAGE_NAME}"

echo "==> [1/4] Submitting keyless Cloud Build (tag=${TAG})"
gcloud builds submit \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --config=cloudbuild.yaml \
  --substitutions="_REGION=${REGION},_REPO=${REPO},_SERVICE=${IMAGE_NAME},_TAG=${TAG}" \
  .

echo "==> [2/4] Resolving immutable Artifact Registry sha256 digest"
DIGEST="$(gcloud artifacts docker images describe \
  "${IMAGE_BASE}:${TAG}" \
  --project="${PROJECT_ID}" \
  --format='value(image_summary.digest)')"

if [[ ! "${DIGEST}" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "ERROR: Invalid or empty digest for ${IMAGE_BASE}:${TAG}: '${DIGEST}'" >&2
  exit 1
fi

DIGEST_IMAGE="${IMAGE_BASE}@${DIGEST}"
echo "    Resolved digest image: ${DIGEST_IMAGE}"

echo "==> [3/4] Applying resource-level Secret Manager IAM bindings (secretmanager.secrets.add-iam-policy-binding)"
for SA in "${API_RUNTIME_SA}" "${WORKER_RUNTIME_SA}" "${PARENT_AGENT_RUNTIME_SA}"; do
  gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
    --project="${PROJECT_ID}" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor"
done

for API_SECRET in "${PII_SECRET_NAME}" "${COOKIE_SECRET_NAME}"; do
  gcloud secrets add-iam-policy-binding "${API_SECRET}" \
    --project="${PROJECT_ID}" \
    --member="serviceAccount:${API_RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor"
done

echo "==> [4/4] Deploying Cloud Run Gen2 services in ${REGION}"
PII_REF="${PII_SECRET_NAME}:latest"
COOKIE_REF="${COOKIE_SECRET_NAME}:latest"

deploy_service() {
  local service_name="$1"
  local service_role="$2"
  local service_sa="$3"
  local ingress="$4"
  local memory_limit="$5"
  local extra_env="$6"
  local secret_spec="$7"
  shift 7

  gcloud run deploy "${service_name}" \
    --project="${PROJECT_ID}" \
    --image="${DIGEST_IMAGE}" \
    --region="${REGION}" \
    --platform=managed \
    --service-account="${service_sa}" \
    --ingress="${ingress}" \
    --no-allow-unauthenticated \
    --execution-environment=gen2 \
    --concurrency=80 \
    --max-instances=10 \
    --cpu=1 \
    --memory="${memory_limit}" \
    --timeout=300 \
    --set-env-vars="GCP_PROJECT=${PROJECT_ID},GCP_REGION=${REGION},VERTEX_AI_LOCATION=${AI_REGION},MAMA_ASSETS_BUCKET=${ASSETS_BUCKET},OTEL_SERVICE_NAME=${service_name},SERVICE_ROLE=${service_role}${extra_env}" \
    --set-secrets="${secret_spec}" \
    "$@"
}

deploy_service \
  "mama-parent-agent" \
  "parent-agent" \
  "${PARENT_AGENT_RUNTIME_SA}" \
  "internal" \
  "1Gi" \
  ",ENABLE_LIVE_AI=true" \
  "GEMINI_API_KEY=${SECRET_NAME}:latest"

deploy_service \
  "mama-curriculum-worker" \
  "worker" \
  "${WORKER_RUNTIME_SA}" \
  "all" \
  "2Gi" \
  ",STORAGE_BACKEND=gcs,MAMA_STATE_BUCKET=${STATE_BUCKET},ENABLE_LIVE_AI=true,PARENT_AGENT_URL=https://mama-parent-agent-753201292914.asia-south1.run.app" \
  "GEMINI_API_KEY=${SECRET_NAME}:latest" \
  --network=default \
  --subnet=default \
  --vpc-egress=all-traffic

deploy_service \
  "mama-api" \
  "api" \
  "${API_RUNTIME_SA}" \
  "all" \
  "1Gi" \
  ",STORAGE_BACKEND=gcs,MAMA_STATE_BUCKET=${STATE_BUCKET},ENABLE_LIVE_AI=true,CLOUD_TASKS_ENABLED=true,CLOUD_TASKS_QUEUE=mama-pack-jobs,WORKER_URL=https://mama-curriculum-worker-753201292914.asia-south1.run.app,PARENT_AGENT_URL=https://mama-parent-agent-753201292914.asia-south1.run.app,BUILDER_ALLOWED_PRINCIPALS=${BUILDER_PRINCIPALS}" \
  "GEMINI_API_KEY=${SECRET_NAME}:latest,MAMA_PII_KEY_B64=${PII_REF},MAMA_COOKIE_SECRET=${COOKIE_REF}"

echo "==> Granting roles/run.invoker on mama-api to ${GATEWAY_INVOKER_SA}"
gcloud run services add-iam-policy-binding "mama-api" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${GATEWAY_INVOKER_SA}" \
  --role="roles/run.invoker"

if [[ "${APPLY_LIFECYCLE}" == "true" ]]; then
  echo "==> Applying GCS quarantine lifecycle rule to gs://${ASSETS_BUCKET}"
  gcloud storage buckets update "gs://${ASSETS_BUCKET}" \
    --lifecycle-file=infra/gcs-quarantine-lifecycle.json
fi

echo "==> Deployment complete using immutable image ${DIGEST_IMAGE}"
