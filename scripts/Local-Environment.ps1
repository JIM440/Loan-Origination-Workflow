$ErrorActionPreference = 'Stop'
$LoanProjectRoot = Split-Path -Parent $PSScriptRoot
function Import-LoanEnvironment {
    $paths = @((Join-Path $LoanProjectRoot '.env'), (Join-Path $LoanProjectRoot '.local\workflow.env'))
    foreach ($path in $paths) {
        if (-not (Test-Path -LiteralPath $path)) { continue }
        foreach ($line in [IO.File]::ReadAllLines($path)) {
            if ($line -notmatch '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { continue }
            $name = $matches[1]; $value = $matches[2].Trim()
            if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) { $value = $value.Substring(1, $value.Length - 2) }
            [Environment]::SetEnvironmentVariable($name, $value, 'Process')
        }
    }
    if ([string]::IsNullOrWhiteSpace($env:LOAN_DB_PASSWORD)) { throw 'Set LOAN_DB_PASSWORD in the ignored root .env or process environment. Its value will not be printed.' }
}
