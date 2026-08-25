#!/bin/bash
set -euo pipefail

DATE=$(date +%Y%m%d_%H%M%S)
BASE="$(dirname "$0")/backups"
WEB="agent_developer_dev-web-1"
DB="agent_developer_dev-db-1"
QDRANT="agent_developer_dev-qdrant-1"

echo "=== Backup started: $DATE ==="
echo ""

mkdir -p "$BASE/postgres" "$BASE/qdrant"

# Step 1: PostgreSQL dump (compress inside container, then copy out)
echo "[1/3] Backing up PostgreSQL..."
docker exec "$DB" sh -c "pg_dump -U postgres postgres | gzip > /tmp/db_$DATE.sql.gz"
docker cp "$DB:/tmp/db_$DATE.sql.gz" "$BASE/postgres/"
docker exec "$DB" rm /tmp/db_$DATE.sql.gz
if [ ! -s "$BASE/postgres/db_$DATE.sql.gz" ]; then
    echo "ERROR: PostgreSQL dump is empty."
    exit 1
fi
echo "  -> Saved: $BASE/postgres/db_$DATE.sql.gz"
echo ""

# Step 2: mediafiles (tar inside container, then copy out)
echo "[2/3] Backing up mediafiles..."
docker exec "$WEB" tar -czf /tmp/mediafiles_$DATE.tar.gz -C /usr/src/app mediafiles
docker cp "$WEB:/tmp/mediafiles_$DATE.tar.gz" "$BASE/"
docker exec "$WEB" rm /tmp/mediafiles_$DATE.tar.gz
if [ ! -s "$BASE/mediafiles_$DATE.tar.gz" ]; then
    echo "ERROR: mediafiles backup empty."
    exit 1
fi
echo "  -> Saved: $BASE/mediafiles_$DATE.tar.gz"
echo ""

# Step 3: Qdrant snapshot (create via API, then copy out)
echo "[3/3] Backing up Qdrant..."
SNAPSHOT_RESPONSE=$(docker exec "$WEB" curl -sf -X POST http://qdrant:6333/snapshots)
SNAPSHOT_NAME=$(echo "$SNAPSHOT_RESPONSE" | sed 's/.*"name":"\([^"]*\)".*/\1/')
if [ -z "$SNAPSHOT_NAME" ] || [ "$SNAPSHOT_NAME" = "$SNAPSHOT_RESPONSE" ]; then
    echo "ERROR: Could not parse snapshot name. API response: $SNAPSHOT_RESPONSE"
    exit 1
fi
docker cp "$QDRANT:/qdrant/snapshots/$SNAPSHOT_NAME" "$BASE/qdrant/"
if [ ! -s "$BASE/qdrant/$SNAPSHOT_NAME" ]; then
    echo "ERROR: Qdrant snapshot file missing or empty."
    exit 1
fi
echo "  -> Saved: $BASE/qdrant/$SNAPSHOT_NAME"
echo ""

echo "=== Backup complete ==="
echo "All backups saved to: $BASE"
