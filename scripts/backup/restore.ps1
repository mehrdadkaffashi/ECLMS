<#
.SYNOPSIS
    Restore the ECLMS PostgreSQL database from a custom-format dump.

.DESCRIPTION
    Uses pg_restore to load a custom-format dump created by backup.ps1.
    The target database is created if it does not exist (idempotent).

.PARAMETER DumpFile
    Path to the .dump file created by backup.ps1.

.PARAMETER DatabaseUrl
    PostgreSQL connection string for the target. Default: from ECLMS_DATABASE_URL env var.

.PARAMETER Clean
    If set, drop existing objects before restoring (--clean).

.PARAMETER NoOwner
    If set, skip restoring ownership (--no-owner).

.EXAMPLE
    .\scripts\backup\restore.ps1 -DumpFile ".\var\backups\eclms-backup-20260830-120000.dump"

.NOTES
    Requires pg_restore in PATH (postgresql-client package).
    The script creates the target database if it does not exist.
    Run migrations after restore: alembic upgrade head
#>

param(
    [Parameter(Mandatory=$true)]
    [string]$DumpFile,

    [string]$DatabaseUrl = $env:ECLMS_DATABASE_URL,

    [switch]$Clean,

    [switch]$NoOwner
)

if (-not (Test-Path $DumpFile)) {
    Write-Error "Dump file not found: $DumpFile"
    exit 1
}

$ResolvedDump = (Resolve-Path -LiteralPath $DumpFile).Path
$DumpInfo = Get-Item -LiteralPath $ResolvedDump
if ($DumpInfo.Length -le 0 -or $DumpInfo.Extension -ne '.dump') {
    Write-Error "Dump file is empty or is not a custom-format .dump artifact: $ResolvedDump"
    exit 1
}

if (-not $DatabaseUrl) {
    Write-Error "ECLMS_DATABASE_URL environment variable is not set."
    exit 1
}

# Parse URL
if ($DatabaseUrl -match '^postgresql(?:\\+asyncpg)?://([^:]+):([^@]+)@([^:]+):(\\d+)/(.+)$') {
    $User = $matches[1]
    $Password = $matches[2]
    $Host = $matches[3]
    $Port = $matches[4]
    $DbName = $matches[5]
} else {
    Write-Error "Could not parse ECLMS_DATABASE_URL. Expected postgresql://user:password@host:port/database."
    exit 1
}

$Env:PGPASSWORD = $Password
trap {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    throw
}

# Ensure target database exists (create if missing)
Write-Host "Ensuring database '$DbName' exists..."
$CreateDbCmd = "SELECT 1 FROM pg_database WHERE datname = '$DbName'"
$Exists = psql --host $Host --port $Port --username $User --dbname postgres --tuples-only --command $CreateDbCmd
if ($Exists.Trim() -ne '1') {
    Write-Host "Creating database '$DbName'..."
    $CreateCmd = 'CREATE DATABASE "' + $DbName + '" OWNER "' + $User + '"'
    $ExitCode = psql --host $Host --port $Port --username $User --dbname postgres --command $CreateCmd
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to create database $DbName"
        exit 1
    }
} else {
    Write-Host "Database '$DbName' already exists."
}

# Restore the dump
Write-Host "Restoring '$DumpFile' into '$DbName'..."
$Args = @(
    '--host', $Host,
    '--port', $Port,
    '--username', $User,
    '--dbname', $DbName,
    '--verbose',
    '--jobs', [Environment]::ProcessorCount
)

if ($Clean) { $Args += '--clean' }
if ($NoOwner) { $Args += '--no-owner' }

$Args += '--file', $DumpFile

$ExitCode = pg_restore @Args 2>&1

if ($LASTEXITCODE -ne 0) {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Write-Error "pg_restore failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}

Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
Write-Host "Restore complete. Run migrations: alembic upgrade head"
