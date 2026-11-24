/** Bindings, vars and secrets available to the Worker (see wrangler.toml and README). */
export interface Env {
  /** D1 database binding. */
  DB: D1Database;

  // Secrets (wrangler secret put …), or .dev.vars locally
  /** base64 of 32 random bytes; generate with `npm run gen-key`. */
  LETTER_KEY: string;
  RESEND_API_KEY: string;
  /** Where letters are delivered. Kept as a secret so it stays out of git. */
  MY_EMAIL: string;

  // Plain vars (wrangler.toml [vars])
  /** e.g. "Future Me <letters@yourdomain.com>"; the domain must be verified in Resend. */
  MAIL_FROM: string;
  /** e.g. "https://yourteam.cloudflareaccess.com" */
  ACCESS_TEAM_DOMAIN: string;
  /** Application Audience (AUD) tag from the Access application. */
  ACCESS_AUD: string;
  /** IANA time zone used for the date picker and for displaying dates, e.g. "Asia/Ho_Chi_Minh". */
  TIMEZONE: string;

  /** Local dev only (.dev.vars): "true" skips the Access check, and only for localhost requests. */
  DEV_BYPASS?: string;
}

export type AppEnv = { Bindings: Env };
