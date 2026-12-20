#!/usr/bin/env bash
# Idempotent turnkey GCP provisioning, keyless Cloud Build, immutable sha256 Cloud Run Gen2
# deployment (asia-south1), and API Gateway + Cloud Armor + Global HTTPS LB rollout for Mama Educator.
# Targets project gdp-event-hrtrj7 using authenticated ADC / WIF only — zero service account JSON keys.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gdp-event-hrtrj7}"
REGION="${REGION:-asia-south1}"
GATEWAY_REGION="${GATEWAY_REGION:-asia-northeast1}"
AI_REGION="${AI_REGION:-global}"
REPO="${REPO:-mama-repo}"
IMAGE_NAME="${IMAGE_NAME:-mama-api}"
SECRET_NAME="${SECRET_NAME:-gemini-api-key}"
PII_SECRET_NAME="${PII_SECRET_NAME:-mama-pii-key}"
COOKIE_SECRET_NAME="${COOKIE_SECRET_NAME:-mama-cookie-secret}"
ASSETS_BUCKET="${ASSETS_BUCKET:-mama-assets-${PROJECT_ID}}"
STATE_BUCKET="${STATE_BUCKET:-mama-state-${PROJECT_ID}}"
WEB_CLIENT_ID_VAL="${WEB_CLIENT_ID:-}"
SKIP_EDGE="${SKIP_EDGE:-false}"

API_RUNTIME_SA="${API_RUNTIME_SA:-mama-api-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
WORKER_RUNTIME_SA="${WORKER_RUNTIME_SA:-mama-worker-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
PARENT_AGENT_RUNTIME_SA="${PARENT_AGENT_RUNTIME_SA:-mama-parent-agent-sa@${PROJECT_ID}.iam.gserviceaccount.com}"
GATEWAY_INVOKER_SA="${GATEWAY_INVOKER_SA:-mama-gateway-invoker@${PROJECT_ID}.iam.gserviceaccount.com}"

if [[ -z "${BUILDER_PRINCIPALS:-}" ]]; then
  ACTIVE_ACCT="$(gcloud config get-value account 2>/dev/null || true)"
  BUILDER_PRINCIPALS="${ACTIVE_ACCT:-admin@${PROJECT_ID}.iam.gserviceaccount.com}"
fi

if [[ -z "${TAG:-}" ]]; then
  if TAG="$(git rev-parse --short HEAD 2>/dev/null)" && [[ -n "${TAG}" ]]; then
    :
  else
    TAG="$(date -u +%Y%m%d-%H%M%S)"
  fi
fi

# ---------------------------------------------------------------------------
# Stage (a): Enable all 16 required GCP APIs
# ---------------------------------------------------------------------------
echo "==> [1/8] Enabling required GCP APIs in ${PROJECT_ID}"
gcloud config unset billing/quota_project --quiet 2>/dev/null || true
gcloud services enable \
  serviceusage.googleapis.com \
  cloudresourcemanager.googleapis.com \
  iam.googleapis.com \
  logging.googleapis.com \
  cloudtrace.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  aiplatform.googleapis.com \
  texttospeech.googleapis.com \
  firestore.googleapis.com \
  storage.googleapis.com \
  cloudkms.googleapis.com \
  identitytoolkit.googleapis.com \
  cloudtasks.googleapis.com \
  cloudscheduler.googleapis.com \
  monitoring.googleapis.com \
  compute.googleapis.com \
  apigateway.googleapis.com \
  servicemanagement.googleapis.com \
  servicecontrol.googleapis.com \
  --project="${PROJECT_ID}" \
  --quiet

# ---------------------------------------------------------------------------
# Stage (b): Provision Artifact Registry, GCS Buckets, Firestore & 4 SAs
# ---------------------------------------------------------------------------
echo "==> [2/8] Provisioning Artifact Registry, GCS buckets, Firestore, and 4 keyless Service Accounts"
if ! gcloud artifacts repositories describe "${REPO}" --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Mama Educator immutable container images" \
    --project="${PROJECT_ID}" \
    --quiet
fi

for BKT in "${ASSETS_BUCKET}" "${STATE_BUCKET}"; do
  if ! gcloud storage buckets describe "gs://${BKT}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud storage buckets create "gs://${BKT}" \
      --project="${PROJECT_ID}" \
      --location="${REGION}" \
      --uniform-bucket-level-access \
      --public-access-prevention \
      --quiet
  else
    gcloud storage buckets update "gs://${BKT}" \
      --project="${PROJECT_ID}" \
      --uniform-bucket-level-access \
      --public-access-prevention \
      --quiet
  fi
done

if [[ -f "infra/gcs-quarantine-lifecycle.json" ]]; then
  gcloud storage buckets update "gs://${ASSETS_BUCKET}" \
    --lifecycle-file="infra/gcs-quarantine-lifecycle.json" \
    --project="${PROJECT_ID}" \
    --quiet
fi

if [[ -d "catalog/evergreen_v1" ]]; then
  gcloud storage cp --recursive catalog/evergreen_v1/* "gs://${ASSETS_BUCKET}/evergreen/" \
    --project="${PROJECT_ID}" \
    --quiet
fi

if ! gcloud firestore databases describe --database="(default)" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud firestore databases create \
    --database="(default)" \
    --location="${REGION}" \
    --type=firestore-native \
    --project="${PROJECT_ID}" \
    --quiet
fi

ensure_sa() {
  local sa_email="$1"
  local display_name="$2"
  local sa_id="${sa_email%%@*}"
  if ! gcloud iam service-accounts describe "${sa_email}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud iam service-accounts create "${sa_id}" \
      --display-name="${display_name}" \
      --project="${PROJECT_ID}" \
      --quiet
  fi
}

ensure_sa "${API_RUNTIME_SA}" "Mama Educator API Runtime SA"
ensure_sa "${WORKER_RUNTIME_SA}" "Mama Educator Curriculum Worker SA"
ensure_sa "${PARENT_AGENT_RUNTIME_SA}" "Mama Educator Parent Agent SA"
ensure_sa "${GATEWAY_INVOKER_SA}" "Mama Educator API Gateway Invoker SA"

for RUNTIME_SA in "${API_RUNTIME_SA}" "${WORKER_RUNTIME_SA}" "${PARENT_AGENT_RUNTIME_SA}"; do
  for PROJ_ROLE in "roles/aiplatform.user" "roles/cloudtrace.agent" "roles/serviceusage.serviceUsageConsumer"; do
    gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
      --member="serviceAccount:${RUNTIME_SA}" \
      --role="${PROJ_ROLE}" \
      --condition=None \
      --quiet >/dev/null
  done
done

PROJECT_NUM="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)' 2>/dev/null || true)"
if [[ -n "${PROJECT_NUM}" ]]; then
  CB_COMPUTE_SA="${PROJECT_NUM}-compute@developer.gserviceaccount.com"
  for CB_ROLE in "roles/cloudbuild.builds.builder" "roles/artifactregistry.writer" "roles/logging.logWriter"; do
    gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
      --member="serviceAccount:${CB_COMPUTE_SA}" \
      --role="${CB_ROLE}" \
      --condition=None \
      --quiet >/dev/null
  done
fi

gcloud storage buckets add-iam-policy-binding "gs://${STATE_BUCKET}" \
  --member="serviceAccount:${API_RUNTIME_SA}" \
  --role="roles/storage.objectAdmin" \
  --project="${PROJECT_ID}" \
  --quiet >/dev/null

for RW_SA in "${API_RUNTIME_SA}" "${WORKER_RUNTIME_SA}"; do
  gcloud storage buckets add-iam-policy-binding "gs://${ASSETS_BUCKET}" \
    --member="serviceAccount:${RW_SA}" \
    --role="roles/storage.objectAdmin" \
    --project="${PROJECT_ID}" \
    --quiet >/dev/null
done

gcloud storage buckets add-iam-policy-binding "gs://${ASSETS_BUCKET}" \
  --member="serviceAccount:${PARENT_AGENT_RUNTIME_SA}" \
  --role="roles/storage.objectViewer" \
  --project="${PROJECT_ID}" \
  --quiet >/dev/null

# ---------------------------------------------------------------------------
# Stage (c): Regional Secret Manager Secrets + Version 1 + Resource IAM
# ---------------------------------------------------------------------------
echo "==> [3/8] Provisioning regional Secret Manager secrets (${REGION}) & resource-level IAM (secretmanager.secrets.add-iam-policy-binding)"
for SEC in "${SECRET_NAME}" "${PII_SECRET_NAME}" "${COOKIE_SECRET_NAME}"; do
  if ! gcloud secrets describe "${SEC}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud secrets create "${SEC}" \
      --project="${PROJECT_ID}" \
      --replication-policy=user-managed \
      --locations="${REGION}" \
      --quiet
  fi
done

add_secret_from_python_csprng() {
  local target_secret="$1"
  local mode="$2"
  local tmp_sec
  tmp_sec="$(mktemp)"
  chmod 600 "${tmp_sec}"
  # Zero echo: generate 32 CSPRNG bytes directly into chmod-600 temp file without newline.
  python3 - "${tmp_sec}" "${mode}" <<'PY'
import base64, os, pathlib, sys
out = pathlib.Path(sys.argv[1])
mode = sys.argv[2]
raw = os.urandom(32)
val = (
    base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    if mode == "urlsafe"
    else base64.b64encode(raw).decode("ascii")
)
out.write_bytes(val.encode("utf-8"))
PY
  gcloud secrets versions add "${target_secret}" \
    --project="${PROJECT_ID}" \
    --data-file="${tmp_sec}" \
    --quiet >/dev/null
  dd if=/dev/zero of="${tmp_sec}" bs=128 count=1 status=none 2>/dev/null || true
  rm -f "${tmp_sec}"
}

if [[ -z "$(gcloud secrets versions list "${PII_SECRET_NAME}" --project="${PROJECT_ID}" --filter="state=ENABLED" --format='value(name)' --limit=1)" ]]; then
  add_secret_from_python_csprng "${PII_SECRET_NAME}" "std"
fi

if [[ -z "$(gcloud secrets versions list "${COOKIE_SECRET_NAME}" --project="${PROJECT_ID}" --filter="state=ENABLED" --format='value(name)' --limit=1)" ]]; then
  add_secret_from_python_csprng "${COOKIE_SECRET_NAME}" "urlsafe"
fi

if [[ -z "$(gcloud secrets versions list "${SECRET_NAME}" --project="${PROJECT_ID}" --filter="state=ENABLED" --format='value(name)' --limit=1)" ]]; then
  if [[ -n "${GEMINI_API_KEY:-}" ]]; then
    TMP_GEM="$(mktemp)"
    chmod 600 "${TMP_GEM}"
    printf '%s' "${GEMINI_API_KEY}" > "${TMP_GEM}"
    gcloud secrets versions add "${SECRET_NAME}" --project="${PROJECT_ID}" --data-file="${TMP_GEM}" --quiet >/dev/null
    dd if=/dev/zero of="${TMP_GEM}" bs=128 count=1 status=none 2>/dev/null || true
    rm -f "${TMP_GEM}"
  else
    echo "ERROR: Secret '${SECRET_NAME}' in '${PROJECT_ID}' has no enabled version. Add version 1 via Secret Manager or export GEMINI_API_KEY before running." >&2
    exit 1
  fi
fi

for SA in "${API_RUNTIME_SA}" "${WORKER_RUNTIME_SA}" "${PARENT_AGENT_RUNTIME_SA}"; do
  gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
    --project="${PROJECT_ID}" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor" \
    --quiet >/dev/null
done

for API_SECRET in "${PII_SECRET_NAME}" "${COOKIE_SECRET_NAME}"; do
  gcloud secrets add-iam-policy-binding "${API_SECRET}" \
    --project="${PROJECT_ID}" \
    --member="serviceAccount:${API_RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor" \
    --quiet >/dev/null
done

# ---------------------------------------------------------------------------
# Stage (d): Keyless Cloud Build -> sha256 Digest -> Cloud Run Gen2 + Edge LB
# ---------------------------------------------------------------------------
IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${IMAGE_NAME}"

echo "==> [4/8] Submitting keyless Cloud Build (tag=${TAG})"
gcloud builds submit \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --config=cloudbuild.yaml \
  --substitutions="_REGION=${REGION},_REPO=${REPO},_SERVICE=${IMAGE_NAME},_TAG=${TAG}" \
  .

echo "==> [5/8] Resolving immutable Artifact Registry sha256 digest"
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

echo "==> [6/8] Deploying Cloud Run Gen2 services in ${REGION}"
PII_REF="${PII_SECRET_NAME}:latest"
COOKIE_REF="${COOKIE_SECRET_NAME}:latest"

deploy_service() {
  local service_name="$1"
  local service_role="$2"
  local service_sa="$3"
  local ingress="$4"
  local extra_env="$5"
  local secret_spec="$6"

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
    --memory=1Gi \
    --timeout=300 \
    --set-env-vars="GCP_PROJECT=${PROJECT_ID},GCP_REGION=${REGION},VERTEX_AI_LOCATION=${AI_REGION},MAMA_ASSETS_BUCKET=${ASSETS_BUCKET},OTEL_SERVICE_NAME=${service_name},SERVICE_ROLE=${service_role}${extra_env}" \
    --set-secrets="${secret_spec}" \
    --quiet
}

deploy_service "mama-parent-agent" "parent-agent" "${PARENT_AGENT_RUNTIME_SA}" "internal" "" "GEMINI_API_KEY=${SECRET_NAME}:latest"
deploy_service "mama-curriculum-worker" "worker" "${WORKER_RUNTIME_SA}" "internal" "" "GEMINI_API_KEY=${SECRET_NAME}:latest"

PARENT_AGENT_URL="$(gcloud run services describe mama-parent-agent --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
API_EXTRA_ENV=",STORAGE_BACKEND=gcs,MAMA_STATE_BUCKET=${STATE_BUCKET},ENABLE_LIVE_AI=true,BUILDER_ALLOWED_PRINCIPALS=${BUILDER_PRINCIPALS},PARENT_AGENT_URL=${PARENT_AGENT_URL}"
if [[ -n "${WEB_CLIENT_ID_VAL}" ]]; then
  API_EXTRA_ENV="${API_EXTRA_ENV},WEB_CLIENT_ID=${WEB_CLIENT_ID_VAL}"
fi

deploy_service \
  "mama-api" \
  "api" \
  "${API_RUNTIME_SA}" \
  "all" \
  "${API_EXTRA_ENV}" \
  "GEMINI_API_KEY=${SECRET_NAME}:latest,MAMA_PII_KEY_B64=${PII_REF},MAMA_COOKIE_SECRET=${COOKIE_REF}"

echo "==> [7/8] Applying Cloud Run service-to-service & Gateway OIDC invoker bindings"
gcloud run services add-iam-policy-binding "mama-api" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${GATEWAY_INVOKER_SA}" \
  --role="roles/run.invoker" \
  --quiet >/dev/null

for CALLER_SA in "${API_RUNTIME_SA}" "${WORKER_RUNTIME_SA}"; do
  gcloud run services add-iam-policy-binding "mama-parent-agent" \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --member="serviceAccount:${CALLER_SA}" \
    --role="roles/run.invoker" \
    --quiet >/dev/null
done

gcloud run services add-iam-policy-binding "mama-curriculum-worker" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${API_RUNTIME_SA}" \
  --role="roles/run.invoker" \
  --quiet >/dev/null

MAMA_API_URL="$(gcloud run services describe mama-api --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
python3 - "${MAMA_API_URL}" "${PROJECT_ID}" <<'PY'
import pathlib, re, sys
api_url, project_id = sys.argv[1], sys.argv[2]
for rel in ("infra/api-gateway-pwa.yaml", "infra/api-gateway-openapi.yaml"):
    p = pathlib.Path(rel)
    if p.is_file():
        txt = p.read_text(encoding="utf-8")
        txt = re.sub(r"(?m)^(\s*address:\s*)https://\S+", rf"\1{api_url}", txt)
        txt = re.sub(r"(?m)^(\s*jwt_audience:\s*)https://\S+", rf"\1{api_url}", txt)
        txt = re.sub(
            r'(?m)^(\s*x-google-issuer:\s*)"https://securetoken\.google\.com/[^"]+"',
            rf'\1"https://securetoken.google.com/{project_id}"',
            txt,
        )
        txt = re.sub(r'(?m)^(\s*x-google-audiences:\s*)"[^"]+"', rf'\1"{project_id}"', txt)
        p.write_text(txt, encoding="utf-8")
PY

if [[ "${SKIP_EDGE}" != "true" ]]; then
  echo "==> [8/8] Deploying API Gateway + Cloud Armor WAF + Global External HTTPS Load Balancer"
  if ! gcloud api-gateway apis describe mama-public-api --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud api-gateway apis create mama-public-api --project="${PROJECT_ID}" --quiet
  fi

  SAFE_TAG="$(echo "${TAG}" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9-]+/-/g; s/^-+//; s/-+$//')"
  API_CFG_ID="mama-pwa-cfg-${SAFE_TAG:-v1}"
  if ! gcloud api-gateway api-configs describe "${API_CFG_ID}" --api=mama-public-api --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud api-gateway api-configs create "${API_CFG_ID}" \
      --api=mama-public-api \
      --openapi-spec=infra/api-gateway-pwa.yaml \
      --backend-auth-service-account="${GATEWAY_INVOKER_SA}" \
      --project="${PROJECT_ID}" \
      --quiet
  fi

  MANAGED_SVC="$(gcloud api-gateway apis describe mama-public-api --project="${PROJECT_ID}" --format='value(managedService)')"
  if [[ -n "${MANAGED_SVC}" ]]; then
    gcloud services enable "${MANAGED_SVC}" --project="${PROJECT_ID}" --quiet
  fi

  if ! gcloud api-gateway gateways describe mama-gw --location="${GATEWAY_REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud api-gateway gateways create mama-gw \
      --api=mama-public-api \
      --api-config="${API_CFG_ID}" \
      --location="${GATEWAY_REGION}" \
      --project="${PROJECT_ID}" \
      --quiet
  else
    gcloud api-gateway gateways update mama-gw \
      --api=mama-public-api \
      --api-config="${API_CFG_ID}" \
      --location="${GATEWAY_REGION}" \
      --project="${PROJECT_ID}" \
      --quiet
  fi

  GW_HOST="$(gcloud api-gateway gateways describe mama-gw --location="${GATEWAY_REGION}" --project="${PROJECT_ID}" --format='value(defaultHostname)')"

  WAF_AVAILABLE="true"
  if ! gcloud compute security-policies describe mama-waf-policy --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    if ! gcloud compute security-policies create mama-waf-policy \
      --type=CLOUD_ARMOR \
      --description="Mama Educator WAF and Rate Limit Policy" \
      --global \
      --project="${PROJECT_ID}" \
      --quiet 2>/dev/null; then
      echo "WARN: Cloud Armor SECURITY_POLICIES quota is 0 on ${PROJECT_ID}; continuing HTTPS LB provisioning without Cloud Armor attachment." >&2
      WAF_AVAILABLE="false"
    fi
  fi

  if [[ "${WAF_AVAILABLE}" == "true" ]]; then
    TMP_WAF="$(mktemp)"
    FP="$(gcloud compute security-policies describe mama-waf-policy --global --project="${PROJECT_ID}" --format='value(fingerprint)')"
    {
      printf 'fingerprint: "%s"\n' "${FP}"
      grep -v '^name:' infra/cloud-armor-policy.yaml
    } > "${TMP_WAF}"
    if ! gcloud compute security-policies import mama-waf-policy --file-name="${TMP_WAF}" --file-format=yaml --global --project="${PROJECT_ID}" --quiet 2>/dev/null; then
      FP2="$(gcloud compute security-policies describe mama-waf-policy --global --project="${PROJECT_ID}" --format='value(fingerprint)')"
      python3 - "${FP2}" "${TMP_WAF}" <<'PY'
import pathlib, re, sys
fp, out_path = sys.argv[1], pathlib.Path(sys.argv[2])
raw = pathlib.Path("infra/cloud-armor-policy.yaml").read_text(encoding="utf-8")
body = "\n".join(ln for ln in raw.splitlines() if not ln.startswith("name:"))
body = re.sub(r"(?ms)^adaptiveProtectionConfig:.*?(?=^advancedOptionsConfig:)", "", body)
out_path.write_text(f'fingerprint: "{fp}"\n{body}\n', encoding="utf-8")
PY
      gcloud compute security-policies import mama-waf-policy --file-name="${TMP_WAF}" --file-format=yaml --global --project="${PROJECT_ID}" --quiet
    fi
    rm -f "${TMP_WAF}"
  fi

  if ! gcloud compute addresses describe mama-lb-ip --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute addresses create mama-lb-ip --ip-version=IPV4 --network-tier=PREMIUM --global --project="${PROJECT_ID}" --quiet
  fi
  LB_IP="$(gcloud compute addresses describe mama-lb-ip --global --project="${PROJECT_ID}" --format='value(address)')"
  SSL_DOMAIN="${LB_IP}.sslip.io"

  if ! gcloud compute ssl-certificates describe mama-ssl-cert --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute ssl-certificates create mama-ssl-cert --domains="${SSL_DOMAIN}" --global --project="${PROJECT_ID}" --quiet
  fi

  if ! gcloud compute network-endpoint-groups describe mama-gw-neg --region="${GATEWAY_REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    if ! gcloud beta compute network-endpoint-groups create mama-gw-neg \
      --region="${GATEWAY_REGION}" \
      --network-endpoint-type=serverless \
      --serverless-deployment-platform=apigateway.googleapis.com \
      --serverless-deployment-resource=mama-gw \
      --project="${PROJECT_ID}" \
      --quiet 2>/dev/null; then
      ADC_BEARER="$(gcloud auth print-access-token)"
      curl -fsS -X POST \
        "https://compute.googleapis.com/compute/beta/projects/${PROJECT_ID}/regions/${GATEWAY_REGION}/networkEndpointGroups" \
        -H "Authorization: Bearer ${ADC_BEARER}" \
        -H "Content-Type: application/json" \
        -d '{"name":"mama-gw-neg","networkEndpointType":"SERVERLESS","serverlessDeployment":{"platform":"apigateway.googleapis.com","resource":"mama-gw"}}' >/dev/null
      unset ADC_BEARER
      sleep 5
    fi
  fi

  if ! gcloud compute backend-services describe mama-pwa-backend --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute backend-services create mama-pwa-backend --load-balancing-scheme=EXTERNAL_MANAGED --global --project="${PROJECT_ID}" --quiet
  fi
  if [[ -z "$(gcloud compute backend-services describe mama-pwa-backend --global --project="${PROJECT_ID}" --format='value(backends)')" ]]; then
    gcloud compute backend-services add-backend mama-pwa-backend \
      --global \
      --network-endpoint-group=mama-gw-neg \
      --network-endpoint-group-region="${GATEWAY_REGION}" \
      --project="${PROJECT_ID}" \
      --quiet
  fi
  if [[ "${WAF_AVAILABLE}" == "true" ]]; then
    gcloud compute backend-services update mama-pwa-backend --security-policy=mama-waf-policy --global --project="${PROJECT_ID}" --quiet
  fi

  if ! gcloud compute url-maps describe mama-url-map --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute url-maps create mama-url-map --default-service=mama-pwa-backend --global --project="${PROJECT_ID}" --quiet
  fi

  if ! gcloud compute target-https-proxies describe mama-https-proxy --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute target-https-proxies create mama-https-proxy \
      --ssl-certificates=mama-ssl-cert \
      --url-map=mama-url-map \
      --global \
      --project="${PROJECT_ID}" \
      --quiet
  fi

  if ! gcloud compute forwarding-rules describe mama-https-fw-rule --global --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud compute forwarding-rules create mama-https-fw-rule \
      --load-balancing-scheme=EXTERNAL_MANAGED \
      --network-tier=PREMIUM \
      --address=mama-lb-ip \
      --global \
      --target-https-proxy=mama-https-proxy \
      --ports=443 \
      --project="${PROJECT_ID}" \
      --quiet
  fi

  echo "==> Edge Ready | Gateway: https://${GW_HOST} | HTTPS LB: https://${SSL_DOMAIN}"
fi

echo "==> Turnkey deployment complete for ${PROJECT_ID} using immutable image ${DIGEST_IMAGE}"
