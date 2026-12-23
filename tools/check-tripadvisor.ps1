# Private, one-time test. Requires Node.js 22+. Never enter an API key as a command.
$ErrorActionPreference = "Stop"
$node = (Get-Command node.exe -CommandType Application).Source
$scriptPath = Join-Path $PSScriptRoot "check-tripadvisor.mjs"
if ($env:TRIPADVISOR_API_KEY) {
    & $node $scriptPath
    return
}
Write-Host "One Terra Location Details request for 34862508. Usage charges may apply."
$secure = Read-Host -AsSecureString "Tripadvisor Terra API key (hidden, blank to cancel)"
if (!$secure -or $secure.Length -eq 0) { return }
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:TRIPADVISOR_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    & $node $scriptPath
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secure.Dispose()
    Remove-Item -LiteralPath Env:TRIPADVISOR_API_KEY -ErrorAction SilentlyContinue
}
