/**
 * The hourly delivery job.
 *
 * For each due letter: claim an attempt (atomic conditional UPDATE), decrypt,
 * send, then mark it delivered. Guarantees:
 *
 * - No double sends from overlapping runs: the claim only succeeds for one
 *   run, and a claimed letter is leased (skipped) for LEASE_MS afterwards.
 * - No double send if we crash between "sent" and "marked delivered": the next
 *   run retries with the same idempotency key, which Resend deduplicates
 *   (keys are remembered for 24 hours; runs are hourly).
 * - No lost letters: failures are recorded and retried every run, up to
 *   MAX_ATTEMPTS. After that the letter is 'failed' and shown in the app with
 *   a Retry button.
 */
import { decryptLetter } from "./crypto";
import { claimLetter, findDueLetters, markDelivered, recordFailure, type LetterRow } from "./db";
import type { Mailer } from "./mailer";
import { renderLetterEmail } from "./views/email";

export const MAX_ATTEMPTS = 5;
export const LEASE_MS = 30 * 60 * 1000;
/** Letters per run; anything left over goes out in the next run. */
export const BATCH_SIZE = 20;

export interface DeliveryDeps {
  db: D1Database;
  key: CryptoKey;
  mailer: Mailer;
  to: string;
  timeZone: string;
  now?: () => Date;
}

export type Outcome = "delivered" | "retrying" | "failed" | "skipped";
export type DeliveryReport = Record<Outcome, string[]>;

export async function deliverDueLetters(deps: DeliveryDeps): Promise<DeliveryReport> {
  const now = deps.now?.() ?? new Date();
  const report: DeliveryReport = { delivered: [], retrying: [], failed: [], skipped: [] };

  const due = await findDueLetters(deps.db, {
    now: now.toISOString(),
    leaseCutoff: new Date(now.getTime() - LEASE_MS).toISOString(),
    maxAttempts: MAX_ATTEMPTS,
    limit: BATCH_SIZE,
  });

  for (const row of due) {
    let outcome: Outcome;
    try {
      outcome = await deliverOne(deps, row, now);
    } catch (err) {
      // Bookkeeping failed (e.g. D1 hiccup). The row is leased, so it's picked up
      // again after LEASE_MS, and the idempotency key prevents a second email.
      console.error(JSON.stringify({ event: "delivery_error", id: row.id, error: errorMessage(err) }));
      outcome = "retrying";
    }
    report[outcome].push(row.id);
    // Log ids and outcomes only, never letter contents.
    console.log(JSON.stringify({ event: "delivery", id: row.id, outcome, attempt: row.attempts + 1 }));
  }

  return report;
}

async function deliverOne(deps: DeliveryDeps, row: LetterRow, now: Date): Promise<Outcome> {
  if (!(await claimLetter(deps.db, row, now.toISOString()))) return "skipped";
  const attempt = row.attempts + 1;

  try {
    const letter = await decryptLetter(deps.key, row);
    const email = await renderLetterEmail({ ...letter, writtenAt: new Date(row.created_at), timeZone: deps.timeZone });
    await deps.mailer.send({
      to: deps.to,
      ...email,
      // Changes whenever the content changes (edit) or a manual retry happens, stable otherwise.
      idempotencyKey: `letter-${row.id}-${row.updated_at}`,
    });
  } catch (err) {
    const giveUp = attempt >= MAX_ATTEMPTS;
    await recordFailure(deps.db, row.id, `Attempt ${attempt}: ${errorMessage(err)}`, giveUp);
    return giveUp ? "failed" : "retrying";
  }

  await markDelivered(deps.db, row.id, now.toISOString());
  return "delivered";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
