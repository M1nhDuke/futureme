import { Hono, type Context } from "hono";
import { decryptBody, decryptLetter, decryptSubject, encryptLetter, importLetterKey } from "./crypto";
import {
  MAX_YEARS_AHEAD,
  PRESETS,
  countdown,
  formatDate,
  formatDateTime,
  isValidTimeZone,
  presetDate,
  toLocalInput,
} from "./dates";
import * as db from "./db";
import type { AppEnv, Env } from "./env";
import { renderMarkdown } from "./markdown";
import { canDelete, canEdit, canOpen } from "./policy";
import { readLetterForm, validateLetterForm, type FormErrors, type LetterFormValues } from "./validation";
import {
  ArchivePage,
  ConfirmDeletePage,
  HomePage,
  LetterFormPage,
  LetterPage,
  MessagePage,
  SealedPage,
  type LetterSummary,
} from "./views/pages";
import { css, js } from "./views/static";

export const routes = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

const NOTICES: Record<string, string> = {
  created: "Letter scheduled. Your future self will hear from you.",
  updated: "Changes saved.",
  deleted: "Letter deleted.",
  retried: "Delivery will be retried within the hour.",
};

// ---- Static assets ----------------------------------------------------------------

routes.get("/static/app.css", (c) => c.body(css, 200, staticHeaders("text/css")));
routes.get("/static/app.js", (c) => c.body(js, 200, staticHeaders("text/javascript")));
routes.get("/favicon.ico", (c) => c.body(null, 204));

// ---- Pages ------------------------------------------------------------------------

routes.get("/", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const [upcomingRows, deliveredRows, deliveredTotal] = await Promise.all([
    db.listUpcoming(c.env.DB),
    db.listDelivered(c.env.DB, 5),
    db.countDelivered(c.env.DB),
  ]);
  const upcoming = await Promise.all(upcomingRows.map((row) => summarize(row, key, tz, now)));
  const delivered = await Promise.all(deliveredRows.map((row) => summarize(row, key, tz, now)));
  const notice = NOTICES[c.req.query("notice") ?? ""];
  return c.render(
    <HomePage upcoming={upcoming} delivered={delivered} deliveredTotal={deliveredTotal} notice={notice} />,
    { title: "Future Me" },
  );
});

routes.get("/new", (c) => {
  const values: LetterFormValues = { subject: "", body: "", preset: "1y", customDate: "", sealed: false };
  return renderForm(c, "new", "/letters", values, {});
});

routes.post("/letters", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const values = readLetterForm(await c.req.parseBody());
  const result = validateLetterForm(values, now, tz);
  if (!result.ok) return renderForm(c, "new", "/letters", values, result.errors, 400);

  const id = crypto.randomUUID();
  const nowIso = now.toISOString();
  const encrypted = await encryptLetter(key, id, result.input);
  await db.insertLetter(c.env.DB, {
    id,
    ...encrypted,
    created_at: nowIso,
    updated_at: nowIso,
    deliver_at: result.input.deliverAt.toISOString(),
    sealed: result.input.sealed ? 1 : 0,
    status: "scheduled",
    delivered_at: null,
    attempts: 0,
    last_attempt_at: null,
    last_error: null,
  });
  return c.redirect("/?notice=created", 303);
});

routes.get("/letters/:id", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const row = await db.getLetter(c.env.DB, c.req.param("id"));
  if (!row) return notFound(c);

  const summary = await summarize(row, key, tz, now);
  if (!summary.canOpen) return c.render(<SealedPage letter={summary} />, { title: "Sealed letter" });

  const bodyHtml = renderMarkdown(await decryptBody(key, row));
  return c.render(<LetterPage letter={{ ...summary, bodyHtml }} />, { title: summary.subject });
});

routes.get("/letters/:id/edit", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const row = await db.getLetter(c.env.DB, c.req.param("id"));
  if (!row) return notFound(c);
  if (!canEdit(row, now)) return cannotEdit(c, row);

  const letter = await decryptLetter(key, row);
  const values: LetterFormValues = {
    subject: letter.subject,
    body: letter.body,
    preset: "custom",
    customDate: toLocalInput(new Date(row.deliver_at), tz),
    sealed: row.sealed === 1,
  };
  return renderForm(c, "edit", `/letters/${row.id}`, values, {});
});

routes.post("/letters/:id", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const row = await db.getLetter(c.env.DB, c.req.param("id"));
  if (!row) return notFound(c);
  if (!canEdit(row, now)) return cannotEdit(c, row);

  const values = readLetterForm(await c.req.parseBody());
  const result = validateLetterForm(values, now, tz);
  if (!result.ok) return renderForm(c, "edit", `/letters/${row.id}`, values, result.errors, 400);

  // Re-encrypting always generates fresh IVs.
  const encrypted = await encryptLetter(key, row.id, result.input);
  const updated = await db.updateLetter(
    c.env.DB,
    row.id,
    { ...encrypted, deliver_at: result.input.deliverAt.toISOString(), sealed: result.input.sealed ? 1 : 0 },
    now.toISOString(),
  );
  if (!updated) return cannotEdit(c, row);
  return c.redirect("/?notice=updated", 303);
});

routes.get("/letters/:id/delete", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const row = await db.getLetter(c.env.DB, c.req.param("id"));
  if (!row) return notFound(c);
  if (!canDelete(row)) return message(c, 403, "Can't delete", "Delivered letters are kept in your archive for good.");
  return c.render(<ConfirmDeletePage letter={await summarize(row, key, tz, now)} />, { title: "Delete letter" });
});

routes.post("/letters/:id/delete", async (c) => {
  const deleted = await db.deleteLetter(c.env.DB, c.req.param("id"));
  if (!deleted) return message(c, 404, "Not deleted", "That letter doesn't exist or was already delivered.");
  return c.redirect("/?notice=deleted", 303);
});

routes.post("/letters/:id/retry", async (c) => {
  const retried = await db.retryLetter(c.env.DB, c.req.param("id"), new Date().toISOString());
  if (!retried) return message(c, 409, "Nothing to retry", "That letter isn't in a failed state.");
  return c.redirect("/?notice=retried", 303);
});

routes.get("/archive", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const rows = await db.listDelivered(c.env.DB);
  const letters = await Promise.all(
    rows.map(async (row) => ({
      ...(await summarize(row, key, tz, now)),
      bodyHtml: renderMarkdown(await decryptBody(key, row)),
    })),
  );
  return c.render(<ArchivePage letters={letters} />, { title: "Archive" });
});

/** Every letter, decrypted, as a JSON download. Includes sealed letters: a backup has to be complete. */
routes.get("/export", async (c) => {
  const { key, tz, now } = await setup(c.env);
  const rows = await db.listAll(c.env.DB);
  const letters = await Promise.all(
    rows.map(async (row) => {
      const { subject, body } = await decryptLetter(key, row);
      return {
        id: row.id,
        subject,
        body,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deliver_at: row.deliver_at,
        sealed: row.sealed === 1,
        status: row.status,
        delivered_at: row.delivered_at,
        attempts: row.attempts,
        last_error: row.last_error,
      };
    }),
  );
  const payload = { app: "futureme", format_version: 1, exported_at: now.toISOString(), time_zone: tz, letters };
  const filename = `futureme-export-${now.toISOString().slice(0, 10)}.json`;
  return c.body(JSON.stringify(payload, null, 2), 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
  });
});

// ---- Helpers ----------------------------------------------------------------------

export function timeZoneOf(env: Pick<Env, "TIMEZONE">): string {
  const tz = env.TIMEZONE || "UTC";
  if (!isValidTimeZone(tz)) throw new Error(`TIMEZONE "${tz}" is not a valid IANA time zone`);
  return tz;
}

async function setup(env: Env) {
  return { key: await importLetterKey(env.LETTER_KEY), tz: timeZoneOf(env), now: new Date() };
}

async function summarize(row: db.LetterRow, key: CryptoKey, tz: string, now: Date): Promise<LetterSummary> {
  const deliverAt = new Date(row.deliver_at);
  return {
    id: row.id,
    subject: await decryptSubject(key, row),
    sealed: row.sealed === 1,
    status: row.status,
    writtenAt: formatDateTime(new Date(row.created_at), tz),
    deliverAt: formatDateTime(deliverAt, tz),
    deliveredAt: row.delivered_at ? formatDateTime(new Date(row.delivered_at), tz) : null,
    countdown: countdown(now, deliverAt, tz),
    canOpen: canOpen(row, now),
    canEdit: canEdit(row, now),
    attempts: row.attempts,
    lastError: row.last_error,
  };
}

function renderForm(
  c: Ctx,
  mode: "new" | "edit",
  action: string,
  values: LetterFormValues,
  errors: FormErrors,
  status: 200 | 400 = 200,
) {
  const tz = timeZoneOf(c.env);
  const now = new Date();
  const presets = PRESETS.map((p) => ({ id: p.id, label: p.label, dateText: formatDate(presetDate(p.months, now, tz), tz) }));
  const max = new Date(now);
  max.setUTCFullYear(max.getUTCFullYear() + MAX_YEARS_AHEAD);
  c.status(status);
  return c.render(
    <LetterFormPage
      mode={mode}
      action={action}
      values={values}
      errors={errors}
      presets={presets}
      minLocal={toLocalInput(now, tz)}
      maxLocal={toLocalInput(max, tz)}
      timeZone={tz}
    />,
    { title: mode === "new" ? "Write a letter" : "Edit letter" },
  );
}

function cannotEdit(c: Ctx, row: db.LetterRow) {
  return row.status === "delivered"
    ? message(c, 403, "Already delivered", "Delivered letters can't be changed. They live in your archive.")
    : message(c, 403, "Sealed", "This letter is sealed until its delivery date. You can still delete it.");
}

export function notFound(c: Ctx) {
  return message(c, 404, "Not found", "There's no letter here.");
}

function message(c: Ctx, status: 403 | 404 | 409 | 500, title: string, text: string) {
  c.status(status);
  return c.render(<MessagePage title={title} message={text} />, { title });
}

function staticHeaders(contentType: string): Record<string, string> {
  return { "Content-Type": `${contentType}; charset=utf-8`, "Cache-Control": "private, max-age=3600" };
}
