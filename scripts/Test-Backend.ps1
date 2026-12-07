. (Join-Path $PSScriptRoot 'Local-Environment.ps1')
Import-LoanEnvironment
# Use a separate database. Never clean, truncate, or migrate the application database for tests.
$databaseContainer = (& docker compose -f (Join-Path $LoanProjectRoot 'compose.yaml') ps -q postgres | Select-Object -First 1)
if (-not $databaseContainer) { throw 'Start the project PostgreSQL service before running backend tests.' }
$exists = & docker exec $databaseContainer psql -U loan_app -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'loan_origination_integration_test'"
if ($LASTEXITCODE -ne 0) { throw 'The local PostgreSQL container is not available.' }
if (($exists -join '').Trim() -ne '1') {
    & docker exec $databaseContainer createdb -U loan_app -O loan_app loan_origination_integration_test
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the isolated integration-test database.' }
}
$LoanTestPort = $env:LOAN_POSTGRES_PORT
if ([string]::IsNullOrWhiteSpace($LoanTestPort)) { $LoanTestPort = '5432' }
$env:LOAN_TEST_DATABASE_URL = 'jdbc:postgresql://127.0.0.1:' + $LoanTestPort + '/loan_origination_integration_test'
Push-Location (Join-Path $LoanProjectRoot 'backend')
try { & .\mvnw.cmd test; if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed.' } }
finally { Pop-Location }
