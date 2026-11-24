import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { accessAuth } from "./auth";
import { importLetterKey } from "./crypto";
import { deliverDueLetters } from "./deliver";
import type { AppEnv, Env } from "./env";
import { createMailer } from "./mailer";
import { renderer } from "./renderer";
import { notFound, routes, timeZoneOf } from "./routes";
import { MessagePage } from "./views/pages";

const app = new Hono<AppEnv>();

// Private content: never cache, never frame, no third-party anything.
app.use("*", async (c, next) => {
  await next();
  const headers = c.res.headers;
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
});
app.use("*", accessAuth()); // 403 unless the request carries a valid Access JWT for MY_EMAIL
app.use("*", csrf()); // form POSTs must come from this origin
app.use("*", renderer);

app.route("/", routes);
app.notFound((c) => notFound(c));
app.onError((err, c) => {
  // Deliberate HTTP errors from middleware (e.g. csrf's 403) keep their status.
  if (err instanceof HTTPException) return err.getResponse();
  // Error messages here never contain letter text (crypto/db errors are content-free).
  console.error(JSON.stringify({ event: "request_error", path: c.req.path, error: err.message }));
  c.status(500);
  return c.render(<MessagePage title="Something went wrong" message="The error was logged. Please try again." />, {
    title: "Error",
  });
});

export async function runScheduledDelivery(env: Env) {
  if (!env.MY_EMAIL) throw new Error("MY_EMAIL is not set");
  const report = await deliverDueLetters({
    db: env.DB,
    key: await importLetterKey(env.LETTER_KEY),
    mailer: createMailer(env),
    to: env.MY_EMAIL,
    timeZone: timeZoneOf(env),
  });
  console.log(
    JSON.stringify({
      event: "delivery_run",
      delivered: report.delivered.length,
      retrying: report.retrying.length,
      failed: report.failed.length,
      skipped: report.skipped.length,
    }),
  );
  return report;
}

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledDelivery(env));
  },
} satisfies ExportedHandler<Env>;
