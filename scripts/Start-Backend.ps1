. (Join-Path $PSScriptRoot 'Local-Environment.ps1')
Import-LoanEnvironment
Push-Location (Join-Path $LoanProjectRoot 'backend')
try { & .\mvnw.cmd spring-boot:run; if ($LASTEXITCODE -ne 0) { throw 'Backend startup failed; inspect the local service logs.' } }
finally { Pop-Location }
