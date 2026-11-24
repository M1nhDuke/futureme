import type { Env } from "./env";

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Same key = same email. Lets a retry after a crash avoid sending twice. */
  idempotencyKey?: string;
}

/**
 * Anything that can send an email. To switch providers (e.g. Cloudflare's
 * send_email binding), implement this interface and return it from createMailer().
 */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export function createMailer(env: Env): Mailer {
  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  if (!env.MAIL_FROM) throw new Error("MAIL_FROM is not set");
  return new ResendMailer(env.RESEND_API_KEY, env.MAIL_FROM);
}

export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly endpoint = "https://api.resend.com/emails",
  ) {}

  async send(mail: Mail): Promise<void> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
    // Resend remembers idempotency keys for 24 hours.
    if (mail.idempotencyKey) headers["Idempotency-Key"] = mail.idempotencyKey;

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ from: this.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    });

    if (!response.ok) {
      // Resend's error body describes the request problem; it doesn't echo the email content.
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`Resend responded ${response.status}: ${detail}`);
    }
  }
}
