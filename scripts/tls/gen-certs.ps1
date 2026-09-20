<#
.SYNOPSIS
    Generates self-signed TLS certificates for local development and staging.
.DESCRIPTION
    Creates `eclms.localhost.crt` and `eclms.localhost.key` in `deploy/tls/`
    so the Nginx reverse proxy can terminate HTTPS immediately without manual setup.
#>

$TlsDir = "deploy/tls"
if (!(Test-Path $TlsDir)) {
    New-Item -ItemType Directory -Path $TlsDir | Out-Null
}

$CertPath = "$TlsDir/eclms.localhost.crt"
$KeyPath = "$TlsDir/eclms.localhost.key"

if ((Test-Path $CertPath) -and (Test-Path $KeyPath)) {
    Write-Host "TLS certificates already exist in $TlsDir. Skipping generation."
    exit 0
}

Write-Host "Generating self-signed TLS certificate for eclms.localhost..."

$OpenSsl = Get-Command openssl -ErrorAction SilentlyContinue
if (-not $OpenSsl) {
    Write-Error "OpenSSL is required to export a PEM certificate/key pair. Install OpenSSL or mount CA-issued PEM files to deploy/tls/."
    exit 1
}

$Cert = New-SelfSignedCertificate `
    -DnsName "localhost", "127.0.0.1", "eclms.localhost" `
    -CertStoreLocation "Cert:\CurrentUser\My" `
    -KeyExportPolicy Exportable `
    -NotAfter (Get-Date).AddYears(5) `
    -FriendlyName "ECLMS Local Dev TLS"

$PfxPath = Join-Path $TlsDir "temp.pfx"
$Pwd = ConvertTo-SecureString -String "eclms" -Force -AsPlainText
try {
    Export-PfxCertificate -Cert $Cert -FilePath $PfxPath -Password $Pwd | Out-Null
    & $OpenSsl.Source pkcs12 -in $PfxPath -out $CertPath -nokeys -password pass:eclms 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "OpenSSL certificate export failed" }
    & $OpenSsl.Source pkcs12 -in $PfxPath -out $KeyPath -nocerts -nodes -password pass:eclms 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "OpenSSL key export failed" }
} finally {
    Remove-Item $PfxPath -ErrorAction SilentlyContinue
}

if (!(Test-Path $CertPath) -or !(Test-Path $KeyPath)) {
    Write-Error "TLS certificate generation did not produce both PEM files."
    exit 1
}

Write-Host "Certificates generated successfully at $TlsDir/"
