param()

$Date = Get-Date -Format "yyyyMMdd_HHmmss"
$Base = Join-Path $PSScriptRoot "backups"
$Web = "agent_developer_dev-web-1"
$Db  = "agent_developer_dev-db-1"
$Qdrant = "agent_developer_dev-qdrant-1"

Write-Host "=== Backup started: $Date ==="
Write-Host ""

New-Item -ItemType Directory -Path (Join-Path $Base "postgres") -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $Base "qdrant") -Force | Out-Null

# Step 1: PostgreSQL
Write-Host "[1/3] Backing up PostgreSQL..."
$PgFile = "$Base\postgres\db_$Date.sql.gz"
docker exec $Db sh -c "pg_dump -U postgres postgres | gzip" > $PgFile
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: pg_dump failed"; exit 1 }
if (-not (Test-Path $PgFile) -or (Get-Item $PgFile).Length -eq 0) {
    Write-Host "ERROR: PostgreSQL dump is empty."
    exit 1
}
Write-Host "  -> Saved: $PgFile"
Write-Host ""

# Step 2: mediafiles
Write-Host "[2/3] Backing up mediafiles..."
$MediaFile = "$Base\mediafiles_$Date.tar.gz"
docker exec $Web tar -czf - -C /usr/src/app mediafiles > $MediaFile
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: tar failed"; exit 1 }
if (-not (Test-Path $MediaFile) -or (Get-Item $MediaFile).Length -eq 0) {
    Write-Host "ERROR: mediafiles backup empty or missing."
    exit 1
}
Write-Host "  -> Saved: $MediaFile"
Write-Host ""

# Step 3: Qdrant
Write-Host "[3/3] Backing up Qdrant..."
$SnapshotResponse = docker exec $Web curl -sf -X POST http://qdrant:6333/snapshots 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: Qdrant snapshot API call failed: $SnapshotResponse"; exit 1 }
$SnapshotName = ($SnapshotResponse -replace '.*"name":"([^"]*)".*', '$1').Trim()
if ([string]::IsNullOrEmpty($SnapshotName) -or $SnapshotName -eq $SnapshotResponse) {
    Write-Host "ERROR: Could not parse snapshot name. API response: $SnapshotResponse"
    exit 1
}
$QdrantFile = "$Base\qdrant\$SnapshotName"
docker exec $Qdrant sh -c "cat /qdrant/snapshots/$SnapshotName" > $QdrantFile
if ($LASTEXITCODE -ne 0 -or (-not (Test-Path $QdrantFile)) -or (Get-Item $QdrantFile).Length -eq 0) {
    Write-Host "ERROR: Qdrant snapshot missing or empty."
    exit 1
}
Write-Host "  -> Saved: $QdrantFile"
Write-Host ""

Write-Host "=== Backup complete ==="
Write-Host "All backups saved to: $Base"
