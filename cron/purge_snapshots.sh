#!/bin/bash
# PANTAU APD — Snapshot purge cron job
# Deletes JPEG snapshots older than 30 days.
#
# Install:
#   sudo cp purge_snapshots.sh /usr/local/bin/
#   sudo chmod +x /usr/local/bin/purge_snapshots.sh
#   echo "0 2 * * * root /usr/local/bin/purge_snapshots.sh >> /var/log/pantau-purge.log 2>&1" \
#     | sudo tee /etc/cron.d/pantau-apd                      

SNAPSHOT_DIR="/opt/pantau-apd/snapshots"
RETENTION_DAYS=30
LOG_PREFIX="[purge_snapshots $(date '+%Y-%m-%d %H:%M:%S')]"

if [ ! -d "$SNAPSHOT_DIR" ]; then
    echo "$LOG_PREFIX Snapshot directory not found: $SNAPSHOT_DIR"
    exit 1
fi

COUNT=$(find "$SNAPSHOT_DIR" -name "*.jpg" -mtime +${RETENTION_DAYS} | wc -l)
find "$SNAPSHOT_DIR" -name "*.jpg" -mtime +${RETENTION_DAYS} -delete

echo "$LOG_PREFIX Purged $COUNT snapshots older than $RETENTION_DAYS days."
