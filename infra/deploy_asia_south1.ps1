<#
.SYNOPSIS
  Idempotent turnkey GCP provisioning, keyless Cloud Build, immutable sha256 Cloud Run Gen2
  deployment (asia-south1), and API Gateway + Cloud Armor + Global HTTPS LB rollout for Mama Educator.
.DESCRIPTION
  Targets project gdp-event-hrtrj7 (asia-south1) using keyless Workload Identity / ADC only
  (zero service account JSON keys, zero echoed secrets):
    (a) Enables all 16 required GCP APIs.
    (b) Creates Artifact Registry (mama-repo), GCS buckets (mama-assets-* + mama-state-* with UBLA,
        Public Access Prevention, 24h quarantine lifecycle, and Evergreen catalog sync),
        Firestore (default) Native DB in asia-south1, and 4 least-privilege Service Accounts.
    (c) Creates regional Secret Manager secrets (gemini-api-key, mama-pii-key, mama-cookie-secret),
        ensures enabled version 1 exists BEFORE Cloud Run deploy, and applies resource-level IAM
        (secretmanager.secrets.add-iam-policy-binding & bucket-level objectAdmin/objectViewer).
    (d) Submits keyless Cloud Build -> resolves immutable sha256:... digest -> deploys mama-parent-agent,
        mama-curriculum-worker (--ingress=internal), and mama-api (--no-allow-unauthenticated, gen2,
        STORAGE_BACKEND=gcs) -> binds run.invoker -> dynamically rewrites mama-api URL into
        infra/api-gateway-pwa.yaml & infra/api-gateway-openapi.yaml -> deploys API Gateway (mama-public-api /
        mama-gw) + Cloud Armor WAF (mama-waf-policy) + Global Static IP (mama-lb-ip) + Managed SSL
        (<IP>.sslip.io) + Serverless NEG + Backend Service + URL Map + HTTPS Proxy + Forwarding Rule (:443).
#>
[CmdletBinding()]
param(
    [string]$ProjectId = "gdp-event-hrtrj7",
    [string]$Region = "asia-south1",
    [string]$GatewayRegion = "asia-northeast1",
    [string]$AiRegion = "global",
    [string]$Repo = "mama-repo",
    [string]$ImageName = "mama-api",
    [string]$Tag = "",
    [string]$SecretName = "gemini-api-key",
    [string]$PiiSecretName = "mama-pii-key",
    [string]$CookieSecretName = "mama-cookie-secret",
    [string]$AssetsBucket = "",
    [string]$StateBucket = "",
    [string]$WebClientId = "",
    [string]$BuilderAllowedPrincipals = "",
    [string]$ApiRuntimeSa = "",
    [string]$WorkerRuntimeSa = "",
    [string]$ParentAgentRuntimeSa = "",
    [string]$GatewayInvokerSa = "",
    [switch]$SkipEdge
)

$ErrorActionPreference = "Stop"

function Invoke-Gcloud {
    param([Parameter(Mandatory = $true)][string[]]$ArgsList)
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & gcloud @ArgsList
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    if ($code -ne 0) {
        throw "gcloud failed with exit code ${code}: gcloud $($ArgsList -join ' ')"
    }
}

function Test-GcloudResource {
    param([Parameter(Mandatory = $true)][string[]]$ArgsList)
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & gcloud @ArgsList 2>$null | Out-Null
        return ($LASTEXITCODE -eq 0)
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

function Get-GcloudValue {
    param([Parameter(Mandatory = $true)][string[]]$ArgsList)
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = & gcloud @ArgsList 2>$null
        if ($LASTEXITCODE -ne 0) { return "" }
        return ("" + ($out -join "`n")).Trim()
    } finally {
        $ErrorActionPreference = $prevPref
    }
}

if ([string]::IsNullOrWhiteSpace($Tag)) {
    $gitSha = Get-GcloudValue -ArgsList @("--version") # warm check
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $rawSha = & git rev-parse --short HEAD 2>$null
    $gitExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($gitExit -eq 0 -and -not [string]::IsNullOrWhiteSpace(("" + $rawSha).Trim())) {
        $Tag = ("" + $rawSha).Trim()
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

if ([string]::IsNullOrWhiteSpace($BuilderAllowedPrincipals)) {
    $activeAcct = Get-GcloudValue -ArgsList @("config", "get-value", "account")
    $BuilderAllowedPrincipals = if ([string]::IsNullOrWhiteSpace($activeAcct)) { "admin@$ProjectId.iam.gserviceaccount.com" } else { $activeAcct }
}

# ---------------------------------------------------------------------------
# Stage (a): Enable all 16 required GCP APIs
# ---------------------------------------------------------------------------
$requiredApis = @(
    "serviceusage.googleapis.com",
    "cloudresourcemanager.googleapis.com",
    "iam.googleapis.com",
    "logging.googleapis.com",
    "cloudtrace.googleapis.com",
    "run.googleapis.com",
    "cloudbuild.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "aiplatform.googleapis.com",
    "texttospeech.googleapis.com",
    "firestore.googleapis.com",
    "storage.googleapis.com",
    "cloudkms.googleapis.com",
    "identitytoolkit.googleapis.com",
    "cloudtasks.googleapis.com",
    "cloudscheduler.googleapis.com",
    "monitoring.googleapis.com",
    "compute.googleapis.com",
    "apigateway.googleapis.com",
    "servicemanagement.googleapis.com",
    "servicecontrol.googleapis.com"
)
Write-Host "==> [1/8] Enabling required GCP APIs in $ProjectId"
[void](Test-GcloudResource -ArgsList @("config", "unset", "billing/quota_project", "--quiet"))
Invoke-Gcloud -ArgsList (@("services", "enable") + $requiredApis + @("--project=$ProjectId", "--quiet"))

# ---------------------------------------------------------------------------
# Stage (b): Provision Artifact Registry, GCS Buckets, Firestore & 4 SAs
# ---------------------------------------------------------------------------
Write-Host "==> [2/8] Provisioning Artifact Registry, GCS buckets, Firestore, and 4 keyless Service Accounts"
if (-not (Test-GcloudResource -ArgsList @("artifacts", "repositories", "describe", $Repo, "--location=$Region", "--project=$ProjectId"))) {
    Invoke-Gcloud -ArgsList @(
        "artifacts", "repositories", "create", $Repo,
        "--repository-format=docker",
        "--location=$Region",
        "--description=Mama Educator immutable container images",
        "--project=$ProjectId",
        "--quiet"
    )
}

foreach ($bkt in @($AssetsBucket, $StateBucket)) {
    $bktUri = "gs://$bkt"
    if (-not (Test-GcloudResource -ArgsList @("storage", "buckets", "describe", $bktUri, "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "storage", "buckets", "create", $bktUri,
            "--project=$ProjectId",
            "--location=$Region",
            "--uniform-bucket-level-access",
            "--public-access-prevention",
            "--quiet"
        )
    } else {
        Invoke-Gcloud -ArgsList @(
            "storage", "buckets", "update", $bktUri,
            "--project=$ProjectId",
            "--uniform-bucket-level-access",
            "--public-access-prevention",
            "--quiet"
        )
    }
}

if (Test-Path -LiteralPath "infra/gcs-quarantine-lifecycle.json") {
    Invoke-Gcloud -ArgsList @(
        "storage", "buckets", "update", "gs://$AssetsBucket",
        "--lifecycle-file=infra/gcs-quarantine-lifecycle.json",
        "--project=$ProjectId",
        "--quiet"
    )
}

if (Test-Path -LiteralPath "catalog/evergreen_v1") {
    Write-Host "    Syncing catalog/evergreen_v1/* to gs://$AssetsBucket/evergreen/"
    Invoke-Gcloud -ArgsList @(
        "storage", "cp", "--recursive",
        "catalog/evergreen_v1/*",
        "gs://$AssetsBucket/evergreen/",
        "--project=$ProjectId",
        "--quiet"
    )
}

if (-not (Test-GcloudResource -ArgsList @("firestore", "databases", "describe", "--database=(default)", "--project=$ProjectId"))) {
    Invoke-Gcloud -ArgsList @(
        "firestore", "databases", "create",
        "--database=(default)",
        "--location=$Region",
        "--type=firestore-native",
        "--project=$ProjectId",
        "--quiet"
    )
}

$saDefinitions = @(
    @{ Id = ($ApiRuntimeSa -split '@')[0]; Email = $ApiRuntimeSa; Name = "Mama Educator API Runtime SA" },
    @{ Id = ($WorkerRuntimeSa -split '@')[0]; Email = $WorkerRuntimeSa; Name = "Mama Educator Curriculum Worker SA" },
    @{ Id = ($ParentAgentRuntimeSa -split '@')[0]; Email = $ParentAgentRuntimeSa; Name = "Mama Educator Parent Agent SA" },
    @{ Id = ($GatewayInvokerSa -split '@')[0]; Email = $GatewayInvokerSa; Name = "Mama Educator API Gateway Invoker SA" }
)
foreach ($saDef in $saDefinitions) {
    if (-not (Test-GcloudResource -ArgsList @("iam", "service-accounts", "describe", $saDef.Email, "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "iam", "service-accounts", "create", $saDef.Id,
            "--display-name=$($saDef.Name)",
            "--project=$ProjectId",
            "--quiet"
        )
    }
}

foreach ($runtimeSa in @($ApiRuntimeSa, $WorkerRuntimeSa, $ParentAgentRuntimeSa) | Select-Object -Unique) {
    foreach ($projRole in @("roles/aiplatform.user", "roles/cloudtrace.agent", "roles/serviceusage.serviceUsageConsumer")) {
        Invoke-Gcloud -ArgsList @(
            "projects", "add-iam-policy-binding", $ProjectId,
            "--member=serviceAccount:$runtimeSa",
            "--role=$projRole",
            "--condition=None",
            "--quiet"
        )
    }
}

$projectNum = Get-GcloudValue -ArgsList @("projects", "describe", $ProjectId, "--format=value(projectNumber)")
if (-not [string]::IsNullOrWhiteSpace($projectNum)) {
    $cbComputeSa = "${projectNum}-compute@developer.gserviceaccount.com"
    foreach ($cbRole in @("roles/cloudbuild.builds.builder", "roles/artifactregistry.writer", "roles/logging.logWriter")) {
        Invoke-Gcloud -ArgsList @(
            "projects", "add-iam-policy-binding", $ProjectId,
            "--member=serviceAccount:$cbComputeSa",
            "--role=$cbRole",
            "--condition=None",
            "--quiet"
        )
    }
}

# Resource-level GCS bucket IAM (least privilege)
Invoke-Gcloud -ArgsList @(
    "storage", "buckets", "add-iam-policy-binding", "gs://$StateBucket",
    "--member=serviceAccount:$ApiRuntimeSa",
    "--role=roles/storage.objectAdmin",
    "--project=$ProjectId",
    "--quiet"
)
foreach ($rwSa in @($ApiRuntimeSa, $WorkerRuntimeSa) | Select-Object -Unique) {
    Invoke-Gcloud -ArgsList @(
        "storage", "buckets", "add-iam-policy-binding", "gs://$AssetsBucket",
        "--member=serviceAccount:$rwSa",
        "--role=roles/storage.objectAdmin",
        "--project=$ProjectId",
        "--quiet"
    )
}
Invoke-Gcloud -ArgsList @(
    "storage", "buckets", "add-iam-policy-binding", "gs://$AssetsBucket",
    "--member=serviceAccount:$ParentAgentRuntimeSa",
    "--role=roles/storage.objectViewer",
    "--project=$ProjectId",
    "--quiet"
)

# ---------------------------------------------------------------------------
# Stage (c): Secret Manager Regional Secrets + Version 1 + Resource IAM
# ---------------------------------------------------------------------------
Write-Host "==> [3/8] Provisioning regional Secret Manager secrets ($Region) & resource-level IAM (secretmanager.secrets.add-iam-policy-binding)"

function Write-SecretVersionSafely {
    param(
        [Parameter(Mandatory = $true)][string]$TargetSecret,
        [Parameter(Mandatory = $true)][string]$PlainPayload
    )
    $tmpPath = Join-Path $env:TEMP ("mama_sec_" + [Guid]::NewGuid().ToString("N") + ".tmp")
    try {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($tmpPath, $PlainPayload, $utf8NoBom)
        Invoke-Gcloud -ArgsList @(
            "secrets", "versions", "add", $TargetSecret,
            "--project=$ProjectId",
            "--data-file=$tmpPath",
            "--quiet"
        )
    } finally {
        if (Test-Path -LiteralPath $tmpPath) {
            [System.IO.File]::WriteAllBytes($tmpPath, (New-Object byte[] 128))
            Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
        }
    }
}

foreach ($sec in @($SecretName, $PiiSecretName, $CookieSecretName)) {
    if (-not (Test-GcloudResource -ArgsList @("secrets", "describe", $sec, "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "secrets", "create", $sec,
            "--project=$ProjectId",
            "--replication-policy=user-managed",
            "--locations=$Region",
            "--quiet"
        )
    }
}

# Ensure mama-pii-key (32-byte CSPRNG standard base64) has an enabled version
$piiVer = Get-GcloudValue -ArgsList @("secrets", "versions", "list", $PiiSecretName, "--project=$ProjectId", "--filter=state=ENABLED", "--format=value(name)", "--limit=1")
if ([string]::IsNullOrWhiteSpace($piiVer)) {
    $rawBytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($rawBytes) } finally { $rng.Dispose() }
    $encodedPii = [Convert]::ToBase64String($rawBytes)
    [Array]::Clear($rawBytes, 0, $rawBytes.Length)
    Write-SecretVersionSafely -TargetSecret $PiiSecretName -PlainPayload $encodedPii
    $encodedPii = $null
}

# Ensure mama-cookie-secret (32-byte CSPRNG URL-safe base64) has an enabled version
$cookieVer = Get-GcloudValue -ArgsList @("secrets", "versions", "list", $CookieSecretName, "--project=$ProjectId", "--filter=state=ENABLED", "--format=value(name)", "--limit=1")
if ([string]::IsNullOrWhiteSpace($cookieVer)) {
    $rawBytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($rawBytes) } finally { $rng.Dispose() }
    $encodedCookie = [Convert]::ToBase64String($rawBytes).Replace('+', '-').Replace('/', '_').TrimEnd('=')
    [Array]::Clear($rawBytes, 0, $rawBytes.Length)
    Write-SecretVersionSafely -TargetSecret $CookieSecretName -PlainPayload $encodedCookie
    $encodedCookie = $null
}

# Ensure gemini-api-key has an enabled version before Cloud Run deploy
$geminiVer = Get-GcloudValue -ArgsList @("secrets", "versions", "list", $SecretName, "--project=$ProjectId", "--filter=state=ENABLED", "--format=value(name)", "--limit=1")
if ([string]::IsNullOrWhiteSpace($geminiVer)) {
    $envGeminiVal = [Environment]::GetEnvironmentVariable("GEMINI_API_KEY")
    if (-not [string]::IsNullOrWhiteSpace($envGeminiVal)) {
        Write-SecretVersionSafely -TargetSecret $SecretName -PlainPayload $envGeminiVal.Trim()
        $envGeminiVal = $null
    } elseif ([Environment]::UserInteractive) {
        $secPrompt = Read-Host -Prompt "Enter initial value for Secret Manager '$SecretName' (input hidden)" -AsSecureString
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPrompt)
        try {
            $plainInput = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
            if ([string]::IsNullOrWhiteSpace($plainInput)) {
                throw "Secret '$SecretName' has no enabled version and empty input was provided."
            }
            Write-SecretVersionSafely -TargetSecret $SecretName -PlainPayload $plainInput.Trim()
            $plainInput = $null
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    } else {
        throw "Secret '$SecretName' in project '$ProjectId' has no enabled version. Add version 1 via 'gcloud secrets versions add $SecretName --data-file=-' or set GEMINI_API_KEY in the shell environment before running."
    }
}

foreach ($sa in @($ApiRuntimeSa, $WorkerRuntimeSa, $ParentAgentRuntimeSa) | Select-Object -Unique) {
    Invoke-Gcloud -ArgsList @(
        "secrets", "add-iam-policy-binding", $SecretName,
        "--project=$ProjectId",
        "--member=serviceAccount:$sa",
        "--role=roles/secretmanager.secretAccessor",
        "--quiet"
    )
}
foreach ($apiOnlySecret in @($PiiSecretName, $CookieSecretName)) {
    Invoke-Gcloud -ArgsList @(
        "secrets", "add-iam-policy-binding", $apiOnlySecret,
        "--project=$ProjectId",
        "--member=serviceAccount:$ApiRuntimeSa",
        "--role=roles/secretmanager.secretAccessor",
        "--quiet"
    )
}

# ---------------------------------------------------------------------------
# Stage (d): Keyless Cloud Build -> sha256 Digest -> 3 Cloud Run Gen2 Services
# ---------------------------------------------------------------------------
$imageBase = "$Region-docker.pkg.dev/$ProjectId/$Repo/$ImageName"

Write-Host "==> [4/8] Submitting keyless Cloud Build (tag=$Tag)"
Invoke-Gcloud -ArgsList @(
    "builds", "submit",
    "--project=$ProjectId",
    "--region=$Region",
    "--config=cloudbuild.yaml",
    "--substitutions=_REGION=$Region,_REPO=$Repo,_SERVICE=$ImageName,_TAG=$Tag",
    "."
)

Write-Host "==> [5/8] Resolving immutable Artifact Registry sha256 digest"
$digest = Get-GcloudValue -ArgsList @(
    "artifacts", "docker", "images", "describe",
    "${imageBase}:${Tag}",
    "--project=$ProjectId",
    "--format=value(image_summary.digest)"
)
if ($digest -notmatch '^sha256:[0-9a-f]{64}$') {
    throw "Failed to resolve valid sha256: digest for ${imageBase}:${Tag}. Got: '$digest'"
}
$digestImage = "${imageBase}@${digest}"
Write-Host "    Resolved digest image: $digestImage"

Write-Host "==> [6/8] Deploying Cloud Run Gen2 services in $Region"
$workerSecretSpec = "GEMINI_API_KEY=${SecretName}:latest"

foreach ($internalSvc in @(
    @{ Name = "mama-parent-agent"; Role = "parent-agent"; Sa = $ParentAgentRuntimeSa },
    @{ Name = "mama-curriculum-worker"; Role = "worker"; Sa = $WorkerRuntimeSa }
)) {
    $internalEnv = "GCP_PROJECT=$ProjectId,GCP_REGION=$Region,VERTEX_AI_LOCATION=$AiRegion,MAMA_ASSETS_BUCKET=$AssetsBucket,OTEL_SERVICE_NAME=$($internalSvc.Name),SERVICE_ROLE=$($internalSvc.Role)"
    Invoke-Gcloud -ArgsList @(
        "run", "deploy", $internalSvc.Name,
        "--project=$ProjectId",
        "--image=$digestImage",
        "--region=$Region",
        "--platform=managed",
        "--service-account=$($internalSvc.Sa)",
        "--ingress=internal",
        "--no-allow-unauthenticated",
        "--execution-environment=gen2",
        "--concurrency=80",
        "--max-instances=10",
        "--cpu=1",
        "--memory=1Gi",
        "--timeout=300",
        "--set-env-vars=$internalEnv",
        "--set-secrets=$workerSecretSpec",
        "--quiet"
    )
}

$parentAgentUrl = Get-GcloudValue -ArgsList @(
    "run", "services", "describe", "mama-parent-agent",
    "--project=$ProjectId",
    "--region=$Region",
    "--format=value(status.url)"
)

$piiRef = "${PiiSecretName}:latest"
$cookieRef = "${CookieSecretName}:latest"
$apiSecretSpec = "GEMINI_API_KEY=${SecretName}:latest,MAMA_PII_KEY_B64=${piiRef},MAMA_COOKIE_SECRET=${cookieRef}"
$apiEnvParts = @(
    "GCP_PROJECT=$ProjectId",
    "GCP_REGION=$Region",
    "VERTEX_AI_LOCATION=$AiRegion",
    "MAMA_ASSETS_BUCKET=$AssetsBucket",
    "MAMA_STATE_BUCKET=$StateBucket",
    "STORAGE_BACKEND=gcs",
    "ENABLE_LIVE_AI=true",
    "BUILDER_ALLOWED_PRINCIPALS=$BuilderAllowedPrincipals",
    "PARENT_AGENT_URL=$parentAgentUrl",
    "OTEL_SERVICE_NAME=mama-api",
    "SERVICE_ROLE=api"
)
if (-not [string]::IsNullOrWhiteSpace($WebClientId)) {
    $apiEnvParts += "WEB_CLIENT_ID=$WebClientId"
}

Invoke-Gcloud -ArgsList @(
    "run", "deploy", "mama-api",
    "--project=$ProjectId",
    "--image=$digestImage",
    "--region=$Region",
    "--platform=managed",
    "--service-account=$ApiRuntimeSa",
    "--ingress=all",
    "--no-allow-unauthenticated",
    "--execution-environment=gen2",
    "--concurrency=80",
    "--max-instances=10",
    "--cpu=1",
    "--memory=1Gi",
    "--timeout=300",
    "--set-env-vars=$($apiEnvParts -join ',')",
    "--set-secrets=$apiSecretSpec",
    "--quiet"
)

Write-Host "==> [7/8] Applying Cloud Run service-to-service & Gateway OIDC invoker bindings"
Invoke-Gcloud -ArgsList @(
    "run", "services", "add-iam-policy-binding", "mama-api",
    "--project=$ProjectId",
    "--region=$Region",
    "--member=serviceAccount:$GatewayInvokerSa",
    "--role=roles/run.invoker",
    "--quiet"
)
foreach ($callerSa in @($ApiRuntimeSa, $WorkerRuntimeSa) | Select-Object -Unique) {
    Invoke-Gcloud -ArgsList @(
        "run", "services", "add-iam-policy-binding", "mama-parent-agent",
        "--project=$ProjectId",
        "--region=$Region",
        "--member=serviceAccount:$callerSa",
        "--role=roles/run.invoker",
        "--quiet"
    )
}
Invoke-Gcloud -ArgsList @(
    "run", "services", "add-iam-policy-binding", "mama-curriculum-worker",
    "--project=$ProjectId",
    "--region=$Region",
    "--member=serviceAccount:$ApiRuntimeSa",
    "--role=roles/run.invoker",
    "--quiet"
)

$mamaApiUrl = Get-GcloudValue -ArgsList @(
    "run", "services", "describe", "mama-api",
    "--project=$ProjectId",
    "--region=$Region",
    "--format=value(status.url)"
)
if ([string]::IsNullOrWhiteSpace($mamaApiUrl)) {
    throw "Unable to resolve deployed mama-api Cloud Run URL."
}
Write-Host "    mama-api URL: $mamaApiUrl"

# Dynamically rewrite mama-api backend URL & project issuer in OpenAPI gateway specs
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
foreach ($specRel in @("infra/api-gateway-pwa.yaml", "infra/api-gateway-openapi.yaml")) {
    if (Test-Path -LiteralPath $specRel) {
        $specContent = Get-Content -LiteralPath $specRel -Raw
        $specContent = [regex]::Replace($specContent, '(?m)^(\s*address:\s*)https://\S+', "`${1}$mamaApiUrl")
        $specContent = [regex]::Replace($specContent, '(?m)^(\s*jwt_audience:\s*)https://\S+', "`${1}$mamaApiUrl")
        $specContent = [regex]::Replace($specContent, '(?m)^(\s*x-google-issuer:\s*)"https://securetoken\.google\.com/[^"]+"', "`${1}`"https://securetoken.google.com/$ProjectId`"")
        $specContent = [regex]::Replace($specContent, '(?m)^(\s*x-google-audiences:\s*)"[^"]+"', "`${1}`"$ProjectId`"")
        [System.IO.File]::WriteAllText((Resolve-Path -LiteralPath $specRel).Path, $specContent, $utf8NoBom)
    }
}

if (-not $SkipEdge) {
    Write-Host "==> [8/8] Deploying API Gateway + Cloud Armor WAF + Global External HTTPS Load Balancer"
    if (-not (Test-GcloudResource -ArgsList @("api-gateway", "apis", "describe", "mama-public-api", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @("api-gateway", "apis", "create", "mama-public-api", "--project=$ProjectId", "--quiet")
    }

    $safeTag = ($Tag.ToLowerInvariant() -replace '[^a-z0-9-]', '-').Trim('-')
    if ([string]::IsNullOrWhiteSpace($safeTag)) { $safeTag = "v1" }
    $apiCfgId = "mama-pwa-cfg-$safeTag"
    if (-not (Test-GcloudResource -ArgsList @("api-gateway", "api-configs", "describe", $apiCfgId, "--api=mama-public-api", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "api-gateway", "api-configs", "create", $apiCfgId,
            "--api=mama-public-api",
            "--openapi-spec=infra/api-gateway-pwa.yaml",
            "--backend-auth-service-account=$GatewayInvokerSa",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    $managedSvc = Get-GcloudValue -ArgsList @("api-gateway", "apis", "describe", "mama-public-api", "--project=$ProjectId", "--format=value(managedService)")
    if (-not [string]::IsNullOrWhiteSpace($managedSvc)) {
        Invoke-Gcloud -ArgsList @("services", "enable", $managedSvc, "--project=$ProjectId", "--quiet")
    }

    if (-not (Test-GcloudResource -ArgsList @("api-gateway", "gateways", "describe", "mama-gw", "--location=$GatewayRegion", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "api-gateway", "gateways", "create", "mama-gw",
            "--api=mama-public-api",
            "--api-config=$apiCfgId",
            "--location=$GatewayRegion",
            "--project=$ProjectId",
            "--quiet"
        )
    } else {
        Invoke-Gcloud -ArgsList @(
            "api-gateway", "gateways", "update", "mama-gw",
            "--api=mama-public-api",
            "--api-config=$apiCfgId",
            "--location=$GatewayRegion",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    $gwHost = Get-GcloudValue -ArgsList @("api-gateway", "gateways", "describe", "mama-gw", "--location=$GatewayRegion", "--project=$ProjectId", "--format=value(defaultHostname)")

    # Cloud Armor WAF policy (mama-waf-policy) — gracefully skips attachment if project SECURITY_POLICIES quota is 0
    $wafAvailable = $true
    if (-not (Test-GcloudResource -ArgsList @("compute", "security-policies", "describe", "mama-waf-policy", "--global", "--project=$ProjectId"))) {
        if (-not (Test-GcloudResource -ArgsList @(
            "compute", "security-policies", "create", "mama-waf-policy",
            "--type=CLOUD_ARMOR",
            "--description=Mama Educator WAF and Rate Limit Policy",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        ))) {
            Write-Warning "Cloud Armor SECURITY_POLICIES quota is 0 on $ProjectId; continuing HTTPS LB provisioning without Cloud Armor attachment."
            $wafAvailable = $false
        }
    }
    if ($wafAvailable) {
        $fp = Get-GcloudValue -ArgsList @("compute", "security-policies", "describe", "mama-waf-policy", "--global", "--project=$ProjectId", "--format=value(fingerprint)")
        $rawArmor = Get-Content -LiteralPath "infra/cloud-armor-policy.yaml" -Raw
        $armorBody = ($rawArmor -split "`r?`n" | Where-Object { $_ -notmatch '^name:\s*' }) -join "`n"
        $tmpArmorFull = Join-Path $env:TEMP ("mama_waf_full_" + [Guid]::NewGuid().ToString("N") + ".yaml")
        $tmpArmorStd = Join-Path $env:TEMP ("mama_waf_std_" + [Guid]::NewGuid().ToString("N") + ".yaml")
        try {
            [System.IO.File]::WriteAllText($tmpArmorFull, ("fingerprint: `"$fp`"`n" + $armorBody), $utf8NoBom)
            if (-not (Test-GcloudResource -ArgsList @("compute", "security-policies", "import", "mama-waf-policy", "--file-name=$tmpArmorFull", "--file-format=yaml", "--global", "--project=$ProjectId", "--quiet"))) {
                $fp2 = Get-GcloudValue -ArgsList @("compute", "security-policies", "describe", "mama-waf-policy", "--global", "--project=$ProjectId", "--format=value(fingerprint)")
                $armorStd = "fingerprint: `"$fp2`"`n" + ($armorBody -replace '(?ms)^adaptiveProtectionConfig:.*?(?=^advancedOptionsConfig:)', '')
                [System.IO.File]::WriteAllText($tmpArmorStd, $armorStd, $utf8NoBom)
                Invoke-Gcloud -ArgsList @(
                    "compute", "security-policies", "import", "mama-waf-policy",
                    "--file-name=$tmpArmorStd",
                    "--file-format=yaml",
                    "--global",
                    "--project=$ProjectId",
                    "--quiet"
                )
            }
        } finally {
            Remove-Item -LiteralPath $tmpArmorFull, $tmpArmorStd -Force -ErrorAction SilentlyContinue
        }
    }

    # Global Static IP + Managed SSL Certificate (<LB-IP>.sslip.io)
    if (-not (Test-GcloudResource -ArgsList @("compute", "addresses", "describe", "mama-lb-ip", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "addresses", "create", "mama-lb-ip",
            "--ip-version=IPV4",
            "--network-tier=PREMIUM",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }
    $lbIp = Get-GcloudValue -ArgsList @("compute", "addresses", "describe", "mama-lb-ip", "--global", "--project=$ProjectId", "--format=value(address)")
    $sslDomain = "${lbIp}.sslip.io"

    if (-not (Test-GcloudResource -ArgsList @("compute", "ssl-certificates", "describe", "mama-ssl-cert", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "ssl-certificates", "create", "mama-ssl-cert",
            "--domains=$sslDomain",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    # Serverless NEG -> API Gateway (REST API fallback if gcloud beta is not installed)
    if (-not (Test-GcloudResource -ArgsList @("compute", "network-endpoint-groups", "describe", "mama-gw-neg", "--region=$GatewayRegion", "--project=$ProjectId"))) {
        if (-not (Test-GcloudResource -ArgsList @(
            "beta", "compute", "network-endpoint-groups", "create", "mama-gw-neg",
            "--region=$GatewayRegion",
            "--network-endpoint-type=serverless",
            "--serverless-deployment-platform=apigateway.googleapis.com",
            "--serverless-deployment-resource=mama-gw",
            "--project=$ProjectId",
            "--quiet"
        ))) {
            $adcBearer = Get-GcloudValue -ArgsList @("auth", "print-access-token")
            $negUri = "https://compute.googleapis.com/compute/beta/projects/${ProjectId}/regions/${GatewayRegion}/networkEndpointGroups"
            $negPayload = @{
                name = "mama-gw-neg"
                networkEndpointType = "SERVERLESS"
                serverlessDeployment = @{
                    platform = "apigateway.googleapis.com"
                    resource = "mama-gw"
                }
            } | ConvertTo-Json -Depth 5
            Invoke-RestMethod -Method Post -Uri $negUri -Headers @{ Authorization = "Bearer $adcBearer"; "Content-Type" = "application/json" } -Body $negPayload | Out-Null
            $adcBearer = $null
            for ($attempt = 0; $attempt -lt 20; $attempt++) {
                if (Test-GcloudResource -ArgsList @("compute", "network-endpoint-groups", "describe", "mama-gw-neg", "--region=$GatewayRegion", "--project=$ProjectId")) { break }
                Start-Sleep -Seconds 2
            }
        }
    }

    # Backend Service (no portName for Serverless NEG) + Cloud Armor + URL Map + HTTPS Proxy + Global Forwarding Rule (:443)
    if (-not (Test-GcloudResource -ArgsList @("compute", "backend-services", "describe", "mama-pwa-backend", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "backend-services", "create", "mama-pwa-backend",
            "--load-balancing-scheme=EXTERNAL_MANAGED",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }
    $existingBackends = Get-GcloudValue -ArgsList @("compute", "backend-services", "describe", "mama-pwa-backend", "--global", "--project=$ProjectId", "--format=value(backends)")
    if ([string]::IsNullOrWhiteSpace($existingBackends)) {
        Invoke-Gcloud -ArgsList @(
            "compute", "backend-services", "add-backend", "mama-pwa-backend",
            "--global",
            "--network-endpoint-group=mama-gw-neg",
            "--network-endpoint-group-region=$GatewayRegion",
            "--project=$ProjectId",
            "--quiet"
        )
    }
    if ($wafAvailable) {
        Invoke-Gcloud -ArgsList @(
            "compute", "backend-services", "update", "mama-pwa-backend",
            "--security-policy=mama-waf-policy",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    if (-not (Test-GcloudResource -ArgsList @("compute", "url-maps", "describe", "mama-url-map", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "url-maps", "create", "mama-url-map",
            "--default-service=mama-pwa-backend",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    if (-not (Test-GcloudResource -ArgsList @("compute", "target-https-proxies", "describe", "mama-https-proxy", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "target-https-proxies", "create", "mama-https-proxy",
            "--ssl-certificates=mama-ssl-cert",
            "--url-map=mama-url-map",
            "--global",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    if (-not (Test-GcloudResource -ArgsList @("compute", "forwarding-rules", "describe", "mama-https-fw-rule", "--global", "--project=$ProjectId"))) {
        Invoke-Gcloud -ArgsList @(
            "compute", "forwarding-rules", "create", "mama-https-fw-rule",
            "--load-balancing-scheme=EXTERNAL_MANAGED",
            "--network-tier=PREMIUM",
            "--address=mama-lb-ip",
            "--global",
            "--target-https-proxy=mama-https-proxy",
            "--ports=443",
            "--project=$ProjectId",
            "--quiet"
        )
    }

    Write-Host "==> Edge Ready | Gateway: https://$gwHost | HTTPS LB: https://$sslDomain"
}

Write-Host "==> Turnkey deployment complete for $ProjectId using immutable image $digestImage"
