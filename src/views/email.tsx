import { formatLongDate } from "../dates";
import { renderMarkdown } from "../markdown";

export interface LetterEmailInput {
  subject: string;
  body: string;
  writtenAt: Date;
  timeZone: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const serif = "Georgia, 'Iowan Old Style', 'Palatino Linotype', serif";
const sans = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Email clients ignore <style> blocks unevenly, so this uses inline styles and a simple table layout. */
export async function renderLetterEmail(letter: LetterEmailInput): Promise<RenderedEmail> {
  const writtenOn = formatLongDate(letter.writtenAt, letter.timeZone);
  const heading = `A letter from your past self, written on ${writtenOn}`;

  const markup = (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{heading}</title>
      </head>
      <body style="margin:0;padding:0;background:#f6f3ee;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f3ee;">
          <tr>
            <td align="center" style="padding:32px 12px;">
              <table
                role="presentation"
                width="100%"
                cellpadding="0"
                cellspacing="0"
                style="max-width:600px;background:#ffffff;border:1px solid #e6e1d8;border-radius:12px;"
              >
                <tr>
                  <td style={`padding:28px 32px 0;font-family:${sans};font-size:13px;letter-spacing:0.04em;color:#8a4b2a;`}>
                    ✉ A LETTER FROM YOUR PAST SELF
                  </td>
                </tr>
                <tr>
                  <td style={`padding:6px 32px 0;font-family:${sans};font-size:14px;color:#6b665e;`}>
                    Written on {writtenOn}
                  </td>
                </tr>
                <tr>
                  <td style="padding:8px 32px 0;">
                    <h1 style={`margin:16px 0 8px;font-family:${serif};font-size:26px;line-height:1.3;color:#1f1d1a;`}>
                      {letter.subject}
                    </h1>
                  </td>
                </tr>
                <tr>
                  <td
                    style={`padding:0 32px 32px;font-family:${serif};font-size:17px;line-height:1.7;color:#1f1d1a;`}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(letter.body) }}
                  />
                </tr>
              </table>
              <p style={`margin:16px 0 0;font-family:${sans};font-size:12px;color:#8a857c;`}>
                Sent by Future Me, your private letters app.
              </p>
            </td>
          </tr>
        </table>
      </body>
    </html>
  );

  const html = `<!doctype html>${await markup.toString()}`;
  const text = `${heading}.\n\n${letter.subject}\n${"=".repeat(Math.min(letter.subject.length, 60))}\n\n${letter.body}\n`;
  return { subject: heading, html, text };
}
