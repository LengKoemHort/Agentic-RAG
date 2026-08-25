param(
    [string]$BackupDir = (Join-Path $PSScriptRoot "backups")
)

$Web = "agent_developer_dev-web-1"
$Db  = "agent_developer_dev-db-1"
$Qdrant = "agent_developer_dev-qdrant-1"

# Find latest backup files
$PgDump = Get-ChildItem (Join-Path $BackupDir "postgres") "db_*.sql.gz" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$MediaTar = Get-ChildItem $BackupDir "mediafiles_*.tar.gz" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$QdSnapshot = Get-ChildItem (Join-Path $BackupDir "qdrant") "*.snapshot" | Sort-Object LastWriteTime -Descending | Select-Object -First 1

if (-not $PgDump) { Write-Host "ERROR: No PostgreSQL backup found"; exit 1 }
if (-not $MediaTar) { Write-Host "ERROR: No mediafiles backup found"; exit 1 }
if (-not $QdSnapshot) { Write-Host "ERROR: No Qdrant backup found"; exit 1 }

Write-Host "=== Restore started ==="
Write-Host "Using: $($PgDump.Name)"
Write-Host "Using: $($MediaTar.Name)"
Write-Host "Using: $($QdSnapshot.Name)"
Write-Host ""
Write-Host "WARNING: This will overwrite all data in PostgreSQL and Qdrant!"
Write-Host "Press Ctrl+C to cancel, or Enter to continue ..."
Read-Host

# Step 1: PostgreSQL restore
Write-Host "[1/3] Restoring PostgreSQL..."
Write-Host "  Dropping and recreating database..."
docker exec $Db psql -U postgres -c "SELECT pg_terminate_backend(pg_stat_activity.pid) FROM pg_stat_activity WHERE pg_stat_activity.datname = 'postgres' AND pid <> pg_backend_pid();" *>$null
docker exec $Db psql -U postgres -c "DROP DATABASE IF EXISTS postgres;" *>$null
docker exec $Db psql -U postgres -c "CREATE DATABASE postgres;" *>$null
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: Failed to recreate database"; exit 1 }
Write-Host "  Restoring data..."
Get-Content $PgDump.FullName | docker exec -i $Db sh -c "gunzip | psql -U postgres" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: PostgreSQL restore failed"; exit 1 }
Write-Host "  -> PostgreSQL restored"
Write-Host ""

# Step 2: mediafiles restore
Write-Host "[2/3] Restoring mediafiles..."
Get-Content $MediaTar.FullName | docker exec -i $Web sh -c "tar -xzf - -C /usr/src/app" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: mediafiles restore failed"; exit 1 }
Write-Host "  -> mediafiles restored"
Write-Host ""

# Step 3: Qdrant restore
Write-Host "[3/3] Restoring Qdrant..."
$SnapshotName = $QdSnapshot.Name
Write-Host "  Copying snapshot to qdrant container..."
Get-Content $QdSnapshot.FullName | docker exec -i $Qdrant sh -c "cat > /qdrant/snapshots/$SnapshotName" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: Failed to copy snapshot"; exit 1 }
Write-Host "  Recovering from snapshot..."
$Result = docker exec $Web curl -sf -X PUT "http://qdrant:6333/snapshots/$SnapshotName" 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: Qdrant restore failed: $Result"; exit 1 }
Write-Host "  -> Qdrant restored ($Result)"
Write-Host ""

Write-Host "=== Restore complete ==="
