import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptLetter, importLetterKey, toBase64 } from "../src/crypto";
import { getLetter, insertLetter, retryLetter, type LetterRow } from "../src/db";
import { LEASE_MS, MAX_ATTEMPTS, deliverDueLetters } from "../src/deliver";
import type { Mail, Mailer } from "../src/mailer";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2027-01-01T12:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);

/** Records what would have been sent. Set `failWith` to make every send throw. */
class FakeMailer implements Mailer {
  sent: Mail[] = [];
  calls = 0;
  failWith: Error | null = null;
  async send(mail: Mail) {
    this.calls++;
    if (this.failWith) throw this.failWith;
    this.sent.push(mail);
  }
}

let key: CryptoKey;

beforeEach(async () => {
  key = await importLetterKey(toBase64(crypto.getRandomValues(new Uint8Array(32))));
  await env.DB.exec("DELETE FROM letters");
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function addLetter(
  overrides: Partial<LetterRow> & { subject?: string; body?: string; encryptWith?: CryptoKey } = {},
): Promise<string> {
  const { subject = "Hello future me", body = "Did you **finish** the project?", encryptWith = key, ...row } = overrides;
  const id = row.id ?? crypto.randomUUID();
  await insertLetter(env.DB, {
    id,
    ...(await encryptLetter(encryptWith, id, { subject, body })),
    created_at: "2026-01-01T08:00:00.000Z",
    updated_at: "2026-01-01T08:00:00.000Z",
    deliver_at: "2027-01-01T11:00:00.000Z",
    sealed: 0,
    status: "scheduled",
    delivered_at: null,
    attempts: 0,
    last_attempt_at: null,
    last_error: null,
    ...row,
  });
  return id;
}

function run(mailer: Mailer, at: Date = NOW) {
  return deliverDueLetters({ db: env.DB, key, mailer, to: "me@example.com", timeZone: "UTC", now: () => at });
}

describe("deliverDueLetters", () => {
  it("sends a due letter, decrypted and formatted, and marks it delivered", async () => {
    const id = await addLetter({ sealed: 1 });
    const mailer = new FakeMailer();

    const report = await run(mailer);

    expect(report.delivered).toEqual([id]);
    expect(mailer.sent).toHaveLength(1);
    const mail = mailer.sent[0]!;
    expect(mail.to).toBe("me@example.com");
    expect(mail.subject).toBe("A letter from your past self, written on January 1, 2026");
    expect(mail.html).toContain("Hello future me");
    expect(mail.html).toContain("Did you <strong>finish</strong> the project?");
    expect(mail.text).toContain("Did you **finish** the project?");
    expect(mail.idempotencyKey).toBe(`letter-${id}-2026-01-01T08:00:00.000Z`);

    expect(await getLetter(env.DB, id)).toMatchObject({
      status: "delivered",
      delivered_at: NOW.toISOString(),
      attempts: 1,
      last_error: null,
    });
  });

  it("delivers letters due exactly now, and leaves future letters alone", async () => {
    const dueNow = await addLetter({ deliver_at: NOW.toISOString() });
    const future = await addLetter({ deliver_at: later(1).toISOString() });
    const mailer = new FakeMailer();

    const report = await run(mailer);

    expect(report.delivered).toEqual([dueNow]);
    expect(await getLetter(env.DB, future)).toMatchObject({ status: "scheduled", attempts: 0, last_attempt_at: null });
  });

  it("ignores letters that are already delivered or failed", async () => {
    await addLetter({ status: "delivered", delivered_at: "2027-01-01T11:00:00.000Z", attempts: 1 });
    await addLetter({ status: "failed", attempts: MAX_ATTEMPTS, last_error: "x" });
    const mailer = new FakeMailer();

    const report = await run(mailer);

    expect(mailer.calls).toBe(0);
    expect(report).toEqual({ delivered: [], retrying: [], failed: [], skipped: [] });
  });

  it("is idempotent: later runs don't send the letter again", async () => {
    await addLetter();
    const mailer = new FakeMailer();

    await run(mailer);
    await run(mailer, later(HOUR));
    await run(mailer, later(2 * HOUR));

    expect(mailer.calls).toBe(1);
  });

  it("never double-sends when two runs overlap", async () => {
    const id = await addLetter();
    const mailer = new FakeMailer();

    const [a, b] = await Promise.all([run(mailer), run(mailer)]);

    expect(mailer.calls).toBe(1);
    expect([...a.delivered, ...b.delivered]).toEqual([id]);
  });

  it("records a failure, waits out the lease, then retries and delivers", async () => {
    const id = await addLetter();
    const mailer = new FakeMailer();
    mailer.failWith = new Error("Resend responded 500: upstream error");

    expect((await run(mailer)).retrying).toEqual([id]);
    expect(await getLetter(env.DB, id)).toMatchObject({
      status: "scheduled",
      attempts: 1,
      last_attempt_at: NOW.toISOString(),
      last_error: "Attempt 1: Resend responded 500: upstream error",
    });

    // Still inside the lease: left alone.
    await run(mailer, later(LEASE_MS - 1000));
    expect(mailer.calls).toBe(1);

    // Next hourly run: retried with the same idempotency key, and delivered.
    mailer.failWith = null;
    expect((await run(mailer, later(HOUR))).delivered).toEqual([id]);
    expect(mailer.sent[0]!.idempotencyKey).toBe(`letter-${id}-2026-01-01T08:00:00.000Z`);
    expect(await getLetter(env.DB, id)).toMatchObject({ status: "delivered", attempts: 2, last_error: null });
  });

  it(`gives up after ${MAX_ATTEMPTS} attempts and marks the letter failed`, async () => {
    const id = await addLetter();
    const mailer = new FakeMailer();
    mailer.failWith = new Error("Resend responded 422: domain not verified");

    for (let i = 0; i < MAX_ATTEMPTS; i++) await run(mailer, later(i * HOUR));

    expect(await getLetter(env.DB, id)).toMatchObject({
      status: "failed",
      attempts: MAX_ATTEMPTS,
      last_error: `Attempt ${MAX_ATTEMPTS}: Resend responded 422: domain not verified`,
    });

    await run(mailer, later(10 * HOUR));
    expect(mailer.calls).toBe(MAX_ATTEMPTS);
  });

  it("a manual retry of a failed letter gets fresh attempts and a fresh idempotency key", async () => {
    const id = await addLetter({ status: "failed", attempts: MAX_ATTEMPTS, last_error: "boom" });
    const mailer = new FakeMailer();

    expect(await retryLetter(env.DB, id, NOW.toISOString())).toBe(true);
    expect((await run(mailer)).delivered).toEqual([id]);
    expect(mailer.sent[0]!.idempotencyKey).toBe(`letter-${id}-${NOW.toISOString()}`);
  });

  it("a letter that can't be decrypted doesn't block the others", async () => {
    const wrongKey = await importLetterKey(toBase64(crypto.getRandomValues(new Uint8Array(32))));
    const broken = await addLetter({ encryptWith: wrongKey, deliver_at: "2027-01-01T10:00:00.000Z" });
    const good = await addLetter();
    const mailer = new FakeMailer();

    const report = await run(mailer);

    expect(report.retrying).toEqual([broken]);
    expect(report.delivered).toEqual([good]);
    expect((await getLetter(env.DB, broken))!.last_error).toMatch(/Could not decrypt/);
  });

  it("never logs or stores letter content", async () => {
    const logged: string[] = [];
    const capture = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
    vi.spyOn(console, "log").mockImplementation(capture);
    vi.spyOn(console, "warn").mockImplementation(capture);
    vi.spyOn(console, "error").mockImplementation(capture);

    const failing = await addLetter({ subject: "SECRET-SUBJECT", body: "SECRET-BODY" });
    await addLetter({ subject: "SECRET-SUBJECT-2", body: "SECRET-BODY-2" });
    const mailer = new FakeMailer();
    mailer.failWith = new Error("Resend responded 500: upstream error");
    await run(mailer);
    mailer.failWith = null;
    await run(mailer, later(HOUR));

    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join("\n")).not.toContain("SECRET");
    const row = await getLetter(env.DB, failing);
    expect(JSON.stringify(row)).not.toContain("SECRET");
  });
});
