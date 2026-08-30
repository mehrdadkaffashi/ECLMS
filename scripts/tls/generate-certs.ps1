<#
.SYNOPSIS
    Generate self-signed TLS certificates for local development.

.DESCRIPTION
    Creates a self-signed certificate and private key for the given domain.
    The certificates are placed in deploy/tls/ and used by nginx for HTTPS.

.PARAMETER Domain
    The domain name for the certificate. Default: eclms.localhost

.EXAMPLE
    .\scripts\tls\generate-certs.ps1 -Domain "eclms.localhost"

.NOTES
    Requires OpenSSL in PATH. Run as Administrator for best results.
#>

param(
    [string]$Domain = "eclms.localhost"
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$TlsDir = Join-Path (Split-Path $ScriptDir) "tls"

if (-not (Test-Path $TlsDir)) {
    New-Item -ItemType Directory -Path $TlsDir -Force | Out-Null
}

$KeyFile = Join-Path $TlsDir "$Domain.key"
$CrtFile = Join-Path $TlsDir "$Domain.crt"

if (Test-Path $KeyFile -and Test-Path $CrtFile) {
    Write-Host "Certificates for $Domain already exist at $TlsDir"
    exit 0
}

Write-Host "Generating self-signed certificate for $Domain..."

# Generate private key
openssl genrsa -out $KeyFile 2048

# Generate certificate with SAN for localhost
$Config = @"
[req]
distinguished_name = req_distinguished_name
req_extensions = v3_req
prompt = no

[req_distinguished_name]
CN = $Domain

[v3_req]
subjectAltName = @alt_names

[alt_names]
DNS.1 = $Domain
DNS.2 = localhost
IP.1 = 127.0.0.1
"@

$ConfigPath = Join-Path $TlsDir "openssl.cnf"
$Config | Out-File -FilePath $ConfigPath -Encoding UTF8

openssl req -new -x509 -key $KeyFile -out $CrtFile -days 365 `
    -subj "/CN=$Domain" `
    -config $ConfigPath `
    -extensions v3_req

# Fix permissions
icacls $KeyFile /inheritance:r /grant:r "$env:USERNAME:(R)" > $null
icacls $CrtFile /inheritance:r /grant:r "$env:USERNAME:(R)" > $null

Write-Host "Generated:"
Write-Host "  Key:  $KeyFile"
Write-Host "  Cert: $CrtFile"
Write-Host ""
Write-Host "Add to C:\Windows\System32\drivers\etc\hosts:"
Write-Host "  127.0.0.1 $Domain"