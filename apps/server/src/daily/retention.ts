import { rmSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { withTransaction } from "../db/database.js";
import { text } from "../db/rows.js";
import { mediaPath } from "../media/store.js";
import { forgetDocuments } from "../documents/store.js";
import { trimDocumentRevisions } from "../documents/revisions.js";
import { purgeTrashedDocuments } from "../documents/tree.js";

export const WORKER_RETENTION_DAYS = 30;
export const MEDIA_GRACE_HOURS = 24;
const DOCUMENT_RETENTION_DAYS = 30;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const UNREFERENCED_MEDIA_SQL = `
SELECT media.id AS id
FROM media
WHERE media.created_at < ?
  AND NOT EXISTS (
    SELECT 1
    FROM messages
    WHERE messages.data IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM json_each(messages.data, '$.attachments') AS attachment
        WHERE json_extract(attachment.value, '$.media') = media.id
      )
  )
  AND NOT EXISTS (
    SELECT 1 FROM document_media WHERE document_media.media_id = media.id
  )
ORDER BY media.id`;

export function pruneWorkers(db: DatabaseSync, now: Date, days = WORKER_RETENTION_DAYS): number {
  const cutoff = new Date(now.getTime() - days * DAY_MS).toISOString();
  return withTransaction(db, () => {
    const deleted = db
      .prepare("DELETE FROM workers WHERE status IN ('done', 'failed', 'cancelled', 'stale') AND updated_at < ?")
      .run(cutoff);
    return Number(deleted.changes);
  });
}

export function collectMedia(db: DatabaseSync, dataDir: string, now: Date, graceHours = MEDIA_GRACE_HOURS): number {
  const cutoff = new Date(now.getTime() - graceHours * HOUR_MS).toISOString();
  const ids = withTransaction(db, () => removeMediaRows(db, cutoff));
  for (const id of ids) rmSync(mediaPath(dataDir, id), { force: true });
  return ids.length;
}

export function retainDocuments(db: DatabaseSync, now: Date, days = DOCUMENT_RETENTION_DAYS): readonly string[] {
  trimDocumentRevisions(db, now, days);
  const removed = purgeTrashedDocuments(db, now, days);
  forgetDocuments(db, removed);
  return removed;
}

function removeMediaRows(db: DatabaseSync, cutoff: string): readonly string[] {
  const rows = db.prepare(UNREFERENCED_MEDIA_SQL).all(cutoff);
  const remove = db.prepare("DELETE FROM media WHERE id = ?");
  const ids: string[] = [];
  for (const row of rows) {
    const id = text(row, "id");
    remove.run(id);
    ids.push(id);
  }
  return ids;
}
