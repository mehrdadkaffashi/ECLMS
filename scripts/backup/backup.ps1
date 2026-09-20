<#
.SYNOPSIS
    Backup the ECLMS PostgreSQL database to a custom-format dump file.

.DESCRIPTION
    Uses pg_dump with the custom format (-Fc) which is compressed and supports
    parallel restore. The dump includes schema and data, but excludes the
    temporary alembic_version table (handled separately).

.PARAMETER OutputDir
    Directory where the dump file will be written. Default: ./var/backups

.PARAMETER DatabaseUrl
    PostgreSQL connection string. Default: from ECLMS_DATABASE_URL env var.

.PARAMETER CompressionLevel
    pg_dump compression level 0-9. Default: 6 (balanced).

.EXAMPLE
    .\scripts\backup\backup.ps1 -OutputDir ".\var\backups"

.NOTES
    Requires pg_dump in PATH (postgresql-client package).
    The dump is written to <OutputDir>/eclms-backup-<timestamp>.dump
#>

param(
    [string]$OutputDir = ".\var\backups",
    [string]$DatabaseUrl = $env:ECLMS_DATABASE_URL,
    [int]$CompressionLevel = 6,
    [ValidateRange(1, 3650)]
    [int]$RetentionDays = 30,
    [switch]$PruneOnly
)

if (-not $PruneOnly -and -not $DatabaseUrl) {
    Write-Error "ECLMS_DATABASE_URL environment variable is not set."
    exit 1
}

# Parse URL: postgresql://user:pass@host:port/dbname
if (-not $PruneOnly) {
    if ($DatabaseUrl -match '^postgresql(?:\\+asyncpg)?://([^:]+):([^@]+)@([^:]+):(\\d+)/(.+)$') {
        $User = $matches[1]
        $Password = $matches[2]
        $Host = $matches[3]
        $Port = $matches[4]
        $DbName = $matches[5]
    } else {
        Write-Error "Could not parse ECLMS_DATABASE_URL: $DatabaseUrl"
        exit 1
    }
}

# Ensure output directory exists
if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

# Retention is applied before the new dump so a failed backup never removes the
# current artifact. Only this script's custom-format dumps are eligible.
$RetentionCutoff = (Get-Date).AddDays(-$RetentionDays)
$ExpiredDumps = Get-ChildItem -Path $OutputDir -Filter "eclms-backup-*.dump" -File |
    Where-Object { $_.LastWriteTime -lt $RetentionCutoff }

if ($PruneOnly) {
    foreach ($ExpiredDump in $ExpiredDumps) {
        Remove-Item -LiteralPath $ExpiredDump.FullName -Force
    }
    @{ retention_days = $RetentionDays; pruned_backups = @($ExpiredDumps).Count } | ConvertTo-Json -Compress
    exit 0
}

if ($PruneOnly) {
    foreach ($ExpiredDump in $ExpiredDumps) {
        Remove-Item -LiteralPath $ExpiredDump.FullName -Force
    }
    @{ retention_days = $RetentionDays; pruned_backups = @($ExpiredDumps).Count } | ConvertTo-Json -Compress
    exit 0
}

$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$DumpFile = Join-Path $OutputDir "eclms-backup-$Timestamp.dump"

Write-Host "Backing up database '$DbName' to '$DumpFile'..."

# pg_dump with custom format (compressed, parallel-restore capable)
$Env:PGPASSWORD = $Password
$ExitCode = pg_dump `
    --host $Host `
    --port $Port `
    --username $User `
    --dbname $DbName `
    --format=custom `
    --compress=$CompressionLevel `
    --no-owner `
    --no-privileges `
    --file=$DumpFile `
    2>&1

if ($LASTEXITCODE -ne 0) {
    Write-Error "pg_dump failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}

# Verify the dump
$DumpSize = (Get-Item $DumpFile).Length / 1MB
Write-Host "Backup complete: $DumpFile ($([math]::Round($DumpSize, 2)) MB)"

foreach ($ExpiredDump in $ExpiredDumps) {
    Remove-Item -LiteralPath $ExpiredDump.FullName -Force
}

# Emit JSON for CI/CD consumption
$Result = @{
    dump_file = $DumpFile
    size_bytes = (Get-Item $DumpFile).Length
    timestamp = $Timestamp
    database = $DbName
    retention_days = $RetentionDays
    pruned_backups = @($ExpiredDumps).Count
} | ConvertTo-Json -Compress
Write-Host $Result