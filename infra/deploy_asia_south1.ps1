<#
.SYNOPSIS
  Keyless Cloud Build + immutable sha256 digest deploy to GCP Cloud Run (asia-south1).
.DESCRIPTION
  Builds and pushes the container via Cloud Build (no service account JSON keys),
  resolves the immutable Artifact Registry sha256 digest, deploys mama-api,
  mama-curriculum-worker (--ingress=internal), and mama-parent-agent (--ingress=internal),
  and applies least-privilege resource-level IAM bindings.
#>
[CmdletBinding()]
param(
    [string]$ProjectId = "geminisprints26pnq-4819",
    [string]$Region = "asia-south1",
    [string]$AiRegion = "global",
    [string]$Repo = "mama-repo",
    [string]$ImageName = "mama-api",
    [string]$Tag = "",
    [string]$SecretName = "gemini-api-key",
    [string]$PiiSecretName = "mama-pii-key",
    [string]$CookieSecretName = "mama-cookie-secret",
    [string]$AssetsBucket = "",
    [string]$StateBucket = "",
    [string]$BuilderAllowedPrincipals = "devstar4819@gcplab.me",
    [string]$ApiRuntimeSa = "",
    [string]$WorkerRuntimeSa = "",
    [string]$ParentAgentRuntimeSa = "",
    [string]$GatewayInvokerSa = "",
    [switch]$ApplyLifecycle
)

$ErrorActionPreference = "Stop"

function Invoke-Gcloud {
    param([Parameter(Mandatory = $true)][string[]]$ArgsList)
    & gcloud @ArgsList
    if ($LASTEXITCODE -ne 0) {
        throw "gcloud failed with exit code ${LASTEXITCODE}: gcloud $($ArgsList -join ' ')"
    }
}

if ([string]::IsNullOrWhiteSpace($Tag)) {
    $gitSha = (& git rev-parse --short HEAD 2>$null)
    if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($gitSha)) {
        $Tag = $gitSha.Trim()
    } else {
        $Tag = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
    }
}

if ([string]::IsNullOrWhiteSpace($AssetsBucket)) { $AssetsBucket = "mama-assets-$ProjectId" }
if ([string]::IsNullOrWhiteSpace($StateBucket)) { $StateBucket = "mama-state-$ProjectId" }
if ([string]::IsNullOrWhiteSpace($ApiRuntimeSa)) { $ApiRuntimeSa = "mama-api-sa@$ProjectId.iam.gserviceaccount.com" }
if ([string]::IsNullOrWhiteSpace($WorkerRuntimeSa)) { $WorkerRuntimeSa = "mama-worker-sa@$ProjectId.iam.gserviceaccount.com" }
if ([string]::IsNullOrWhiteSpace($ParentAgentRuntimeSa)) { $ParentAgentRuntimeSa = "mama-parent-agent-sa@$ProjectId.iam.gserviceaccount.com" }
if ([string]::IsNullOrWhiteSpace($GatewayInvokerSa)) { $GatewayInvokerSa = "mama-gateway-invoker@$ProjectId.iam.gserviceaccount.com" }

$imageBase = "$Region-docker.pkg.dev/$ProjectId/$Repo/$ImageName"

Write-Host "==> [1/4] Submitting keyless Cloud Build (tag=$Tag)"
Invoke-Gcloud -ArgsList @(
    "builds", "submit",
    "--project=$ProjectId",
    "--region=$Region",
    "--config=cloudbuild.yaml",
    "--substitutions=_REGION=$Region,_REPO=$Repo,_SERVICE=$ImageName,_TAG=$Tag",
    "."
)

Write-Host "==> [2/4] Resolving immutable Artifact Registry sha256 digest"
$digest = (& gcloud artifacts docker images describe "${imageBase}:${Tag}" `
    --project=$ProjectId `
    --format="value(image_summary.digest)").Trim()
if ($LASTEXITCODE -ne 0 -or $digest -notmatch '^sha256:[0-9a-f]{64}$') {
    throw "Failed to resolve valid sha256 digest for ${imageBase}:${Tag}. Got: '$digest'"
}
$digestImage = "${imageBase}@${digest}"
Write-Host "    Resolved digest image: $digestImage"

Write-Host "==> [3/4] Applying resource-level Secret Manager IAM bindings (secretmanager.secrets.add-iam-policy-binding)"
foreach ($sa in @($ApiRuntimeSa, $WorkerRuntimeSa, $ParentAgentRuntimeSa) | Select-Object -Unique) {
    Invoke-Gcloud -ArgsList @(
        "secrets", "add-iam-policy-binding", $SecretName,
        "--project=$ProjectId",
        "--member=serviceAccount:$sa",
        "--role=roles/secretmanager.secretAccessor"
    )
}
foreach ($apiOnlySecret in @($PiiSecretName, $CookieSecretName)) {
    Invoke-Gcloud -ArgsList @(
        "secrets", "add-iam-policy-binding", $apiOnlySecret,
        "--project=$ProjectId",
        "--member=serviceAccount:$ApiRuntimeSa",
        "--role=roles/secretmanager.secretAccessor"
    )
}

Write-Host "==> [4/4] Deploying Cloud Run Gen2 services in $Region"
$piiRef = "${PiiSecretName}:latest"
$cookieRef = "${CookieSecretName}:latest"
$apiSecretSpec = "GEMINI_API_KEY=${SecretName}:latest,MAMA_PII_KEY_B64=${piiRef},MAMA_COOKIE_SECRET=${cookieRef}"
$workerSecretSpec = "GEMINI_API_KEY=${SecretName}:latest"

$services = @(
    @{
        Name = "mama-parent-agent"
        Role = "parent-agent"
        Sa = $ParentAgentRuntimeSa
        Ingress = "internal"
        Memory = "1Gi"
        VpcArgs = @()
        ExtraEnv = ",ENABLE_LIVE_AI=true"
        SecretSpec = $workerSecretSpec
    },
    @{
        Name = "mama-curriculum-worker"
        Role = "worker"
        Sa = $WorkerRuntimeSa
        Ingress = "all"
        Memory = "2Gi"
        VpcArgs = @("--network=default", "--subnet=default", "--vpc-egress=all-traffic")
        ExtraEnv = ",STORAGE_BACKEND=gcs,MAMA_STATE_BUCKET=$StateBucket,ENABLE_LIVE_AI=true,PARENT_AGENT_URL=https://mama-parent-agent-753201292914.asia-south1.run.app"
        SecretSpec = $workerSecretSpec
    },
    @{
        Name = "mama-api"
        Role = "api"
        Sa = $ApiRuntimeSa
        Ingress = "all"
        Memory = "1Gi"
        VpcArgs = @()
        ExtraEnv = ",STORAGE_BACKEND=gcs,MAMA_STATE_BUCKET=$StateBucket,ENABLE_LIVE_AI=true,CLOUD_TASKS_ENABLED=true,CLOUD_TASKS_QUEUE=mama-pack-jobs,WORKER_URL=https://mama-curriculum-worker-753201292914.asia-south1.run.app,PARENT_AGENT_URL=https://mama-parent-agent-753201292914.asia-south1.run.app,BUILDER_ALLOWED_PRINCIPALS=$BuilderAllowedPrincipals"
        SecretSpec = $apiSecretSpec
    }
)

foreach ($svc in $services) {
    $envVars = "GCP_PROJECT=$ProjectId,GCP_REGION=$Region,VERTEX_AI_LOCATION=$AiRegion,MAMA_ASSETS_BUCKET=$AssetsBucket,OTEL_SERVICE_NAME=$($svc.Name),SERVICE_ROLE=$($svc.Role)$($svc.ExtraEnv)"
    $deployArgs = @(
        "run", "deploy", $svc.Name,
        "--project=$ProjectId",
        "--image=$digestImage",
        "--region=$Region",
        "--platform=managed",
        "--service-account=$($svc.Sa)",
        "--ingress=$($svc.Ingress)",
        "--no-allow-unauthenticated",
        "--execution-environment=gen2",
        "--concurrency=80",
        "--max-instances=10",
        "--cpu=1",
        "--memory=$($svc.Memory)",
        "--timeout=300",
        "--set-env-vars=$envVars",
        "--set-secrets=$($svc.SecretSpec)"
    ) + $svc.VpcArgs
    Invoke-Gcloud -ArgsList $deployArgs
}

Write-Host "==> Granting roles/run.invoker on mama-api to $GatewayInvokerSa"
Invoke-Gcloud -ArgsList @(
    "run", "services", "add-iam-policy-binding", "mama-api",
    "--project=$ProjectId",
    "--region=$Region",
    "--member=serviceAccount:$GatewayInvokerSa",
    "--role=roles/run.invoker"
)

if ($ApplyLifecycle) {
    Write-Host "==> Applying GCS quarantine lifecycle rule to gs://$AssetsBucket"
    Invoke-Gcloud -ArgsList @(
        "storage", "buckets", "update", "gs://$AssetsBucket",
        "--lifecycle-file=infra/gcs-quarantine-lifecycle.json"
    )
}

Write-Host "==> Deployment complete using immutable image $digestImage"
