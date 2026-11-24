/** Every D1 query lives here. Rows hold ciphertext only; see crypto.ts. */

export type LetterStatus = "scheduled" | "delivered" | "failed";

export interface LetterRow {
  id: string;
  subject_enc: string;
  body_enc: string;
  iv: string;
  created_at: string;
  updated_at: string;
  deliver_at: string;
  sealed: number; // 0 | 1
  status: LetterStatus;
  delivered_at: string | null;
  attempts: number;
  last_attempt_at: string | null;
  last_error: string | null;
}

/** The writable, user-controlled part of a letter. */
export interface LetterContent {
  subject_enc: string;
  body_enc: string;
  iv: string;
  deliver_at: string;
  sealed: number;
}

export async function insertLetter(db: D1Database, row: LetterRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO letters (id, subject_enc, body_enc, iv, created_at, updated_at, deliver_at, sealed,
                            status, delivered_at, attempts, last_attempt_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id, row.subject_enc, row.body_enc, row.iv, row.created_at, row.updated_at, row.deliver_at, row.sealed,
      row.status, row.delivered_at, row.attempts, row.last_attempt_at, row.last_error,
    )
    .run();
}

export function getLetter(db: D1Database, id: string): Promise<LetterRow | null> {
  return db.prepare("SELECT * FROM letters WHERE id = ?").bind(id).first<LetterRow>();
}

/** Scheduled and failed letters, soonest first. */
export async function listUpcoming(db: D1Database): Promise<LetterRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM letters WHERE status != 'delivered' ORDER BY deliver_at ASC")
    .all<LetterRow>();
  return results;
}

/** Delivered letters, most recently written first. Pass a limit for the home page preview. */
export async function listDelivered(db: D1Database, limit = -1): Promise<LetterRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM letters WHERE status = 'delivered' ORDER BY created_at DESC LIMIT ?")
    .bind(limit)
    .all<LetterRow>();
  return results;
}

export async function countDelivered(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM letters WHERE status = 'delivered'").first<{ n: number }>();
  return row?.n ?? 0;
}

export async function listAll(db: D1Database): Promise<LetterRow[]> {
  const { results } = await db.prepare("SELECT * FROM letters ORDER BY created_at ASC").all<LetterRow>();
  return results;
}

/** Replace a not-yet-delivered letter's content and reschedule it from scratch. Returns false if it's gone or delivered. */
export async function updateLetter(db: D1Database, id: string, content: LetterContent, now: string): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE letters
          SET subject_enc = ?, body_enc = ?, iv = ?, deliver_at = ?, sealed = ?, updated_at = ?,
              status = 'scheduled', attempts = 0, last_attempt_at = NULL, last_error = NULL
        WHERE id = ? AND status != 'delivered'`,
    )
    .bind(content.subject_enc, content.body_enc, content.iv, content.deliver_at, content.sealed, now, id)
    .run();
  return result.meta.changes === 1;
}

export async function deleteLetter(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM letters WHERE id = ? AND status != 'delivered'").bind(id).run();
  return result.meta.changes === 1;
}

/**
 * Give a failed letter 5 fresh attempts. Bumping updated_at also gives the next
 * send a fresh idempotency key, in case the mail provider cached the earlier failure.
 */
export async function retryLetter(db: D1Database, id: string, now: string): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE letters
          SET status = 'scheduled', attempts = 0, last_attempt_at = NULL, last_error = NULL, updated_at = ?
        WHERE id = ? AND status = 'failed'`,
    )
    .bind(now, id)
    .run();
  return result.meta.changes === 1;
}

// ---- Delivery job -------------------------------------------------------------

/** Scheduled letters that are due, have attempts left, and aren't leased by a recent attempt. */
export async function findDueLetters(
  db: D1Database,
  opts: { now: string; leaseCutoff: string; maxAttempts: number; limit: number },
): Promise<LetterRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM letters
        WHERE status = 'scheduled' AND deliver_at <= ? AND attempts < ?
          AND (last_attempt_at IS NULL OR last_attempt_at <= ?)
        ORDER BY deliver_at ASC
        LIMIT ?`,
    )
    .bind(opts.now, opts.maxAttempts, opts.leaseCutoff, opts.limit)
    .all<LetterRow>();
  return results;
}

/**
 * Atomically claim one delivery attempt. Succeeds only if nobody else has touched
 * the row since we read it (same status and attempt count), so two overlapping
 * cron runs can never both send the same letter.
 */
export async function claimLetter(db: D1Database, row: LetterRow, now: string): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE letters SET attempts = attempts + 1, last_attempt_at = ?
        WHERE id = ? AND status = 'scheduled' AND attempts = ? AND updated_at = ?`,
    )
    .bind(now, row.id, row.attempts, row.updated_at)
    .run();
  return result.meta.changes === 1;
}

export async function markDelivered(db: D1Database, id: string, now: string): Promise<void> {
  await db
    .prepare("UPDATE letters SET status = 'delivered', delivered_at = ?, last_error = NULL WHERE id = ?")
    .bind(now, id)
    .run();
}

export async function recordFailure(db: D1Database, id: string, error: string, giveUp: boolean): Promise<void> {
  await db
    .prepare("UPDATE letters SET last_error = ?, status = ? WHERE id = ? AND status = 'scheduled'")
    .bind(error.slice(0, 500), giveUp ? "failed" : "scheduled", id)
    .run();
}
