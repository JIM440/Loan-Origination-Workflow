. (Join-Path $PSScriptRoot 'Local-Environment.ps1')
& docker info --format '{{.ServerVersion}}' > $null
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop before initializing the local services. No credentials were changed.' }
$envPath = Join-Path $LoanProjectRoot '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
    $LoanComposeProject = $env:COMPOSE_PROJECT_NAME
    if ([string]::IsNullOrWhiteSpace($LoanComposeProject)) {
        $LoanComposeProject = ((Split-Path -Leaf $LoanProjectRoot).ToLowerInvariant() -replace '[^a-z0-9_-]', '') -replace '^[^a-z0-9]+', ''
    }
    $existingVolume = & docker volume ls --filter ('label=com.docker.compose.project=' + $LoanComposeProject) --filter 'label=com.docker.compose.volume=loan_postgres_data' --format '{{.Name}}'
    if ($existingVolume) { throw 'Existing database data was found without its root .env. Restore the original credentials before continuing.' }
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [IO.File]::WriteAllText($envPath, ('LOAN_DB_PASSWORD=' + [Convert]::ToBase64String($bytes) + [Environment]::NewLine))
}
Push-Location $LoanProjectRoot
try {
    & docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL startup failed.' }
    & node (Join-Path $PSScriptRoot 'setup-keycloak.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Keycloak setup failed.' }
} finally { Pop-Location }
