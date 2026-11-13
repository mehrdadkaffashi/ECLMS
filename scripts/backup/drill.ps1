<#
.SYNOPSIS
    Restore a backup into a temporary database and verify its shape.

.DESCRIPTION
    This is a non-production recovery drill. It creates a uniquely named
    scratch database on the same PostgreSQL server, restores the dump, checks
    the Alembic revision and public table count, then removes the scratch DB.

.EXAMPLE
    .\scripts\backup\drill.ps1 -DumpFile .\var\backups\eclms-backup.dump
#>

param(
    [Parameter(Mandatory = $true)]
    [string]$DumpFile,
    [string]$DatabaseUrl = $env:ECLMS_DATABASE_URL,
    [switch]$KeepDatabase
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $DumpFile)) {
    throw "Dump file not found: $DumpFile"
}
$ResolvedDump = (Resolve-Path -LiteralPath $DumpFile).Path
if ((Get-Item -LiteralPath $ResolvedDump).Length -le 0) {
    throw "Dump file is empty: $ResolvedDump"
}
if (-not $DatabaseUrl) {
    throw 'ECLMS_DATABASE_URL is not set.'
}
if ($DatabaseUrl -notmatch '^postgresql(?:\+asyncpg)?://([^:]+):([^@]+)@([^:]+):(\d+)/(.+)$') {
    throw 'Database URL must use postgresql://user:password@host:port/database.'
}

$User = $matches[1]
$Password = $matches[2]
$DbHost = $matches[3]
$Port = $matches[4]
$SourceDb = $matches[5]
$ScratchDb = 'eclms_restore_drill_' + (Get-Date -Format 'yyyyMMddHHmmss')
$Env:PGPASSWORD = $Password
$Created = $false

try {
    Write-Host "Creating scratch database '$ScratchDb'..."
    & psql --host $DbHost --port $Port --username $User --dbname postgres --command ('CREATE DATABASE "' + $ScratchDb + '"') | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Could not create scratch database '$ScratchDb'." }
    $Created = $true

    Write-Host "Restoring '$ResolvedDump'..."
    $RestoreArgs = @('--host', $DbHost, '--port', $Port, '--username', $User,
        '--dbname', $ScratchDb, '--no-owner', '--exit-on-error', $ResolvedDump)
    & pg_restore @RestoreArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed.' }

    $Revision = (& psql --host $DbHost --port $Port --username $User --dbname $ScratchDb --tuples-only --no-align --command 'SELECT version_num FROM alembic_version LIMIT 1').Trim()
    $TableCount = (& psql --host $DbHost --port $Port --username $User --dbname $ScratchDb --tuples-only --no-align --command "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'").Trim()
    if ($LASTEXITCODE -ne 0 -or -not $Revision -or [int]$TableCount -le 0) {
        throw 'Restored database verification failed.'
    }

    [ordered]@{
        status = 'passed'
        source_database = $SourceDb
        scratch_database = $ScratchDb
        alembic_revision = $Revision
        public_table_count = [int]$TableCount
        dump_file = $ResolvedDump
        cleaned_up = (-not $KeepDatabase)
    } | ConvertTo-Json -Compress
}
finally {
    if ($Created -and -not $KeepDatabase) {
        Write-Host "Dropping scratch database '$ScratchDb'..."
        & psql --host $DbHost --port $Port --username $User --dbname postgres --command ('DROP DATABASE IF EXISTS "' + $ScratchDb + '"') | Out-Host
    }
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
