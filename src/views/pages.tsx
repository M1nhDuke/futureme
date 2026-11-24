import type { LetterStatus } from "../db";
import type { FormErrors, LetterFormValues } from "../validation";
import { BODY_MAX, SUBJECT_MAX } from "../validation";

/** Everything the letter list needs, already decrypted (subject only) and formatted. */
export interface LetterSummary {
  id: string;
  subject: string;
  sealed: boolean;
  status: LetterStatus;
  writtenAt: string;
  deliverAt: string;
  deliveredAt: string | null;
  countdown: string;
  canOpen: boolean;
  canEdit: boolean;
  attempts: number;
  lastError: string | null;
}

export interface FullLetter extends LetterSummary {
  bodyHtml: string;
}

// ---- Home ---------------------------------------------------------------------

export function HomePage(props: {
  upcoming: LetterSummary[];
  delivered: LetterSummary[];
  deliveredTotal: number;
  notice?: string;
}) {
  const { upcoming, delivered, deliveredTotal, notice } = props;
  return (
    <>
      {notice && <p class="notice">{notice}</p>}
      <h1>Letters to your future self</h1>
      <div class="actions">
        <a class="btn btn-primary" href="/new">
          Write a letter
        </a>
      </div>

      <h2 class="section">Upcoming ({upcoming.length})</h2>
      {upcoming.length === 0 ? (
        <p class="empty">Nothing on its way yet. Write something your future self should read.</p>
      ) : (
        upcoming.map((letter) => <UpcomingCard letter={letter} />)
      )}

      <h2 class="section">Delivered ({deliveredTotal})</h2>
      {delivered.length === 0 ? (
        <p class="empty">No letters have arrived yet.</p>
      ) : (
        delivered.map((letter) => <DeliveredCard letter={letter} />)
      )}
      {deliveredTotal > delivered.length && (
        <p class="more">
          <a href="/archive">See all {deliveredTotal} in the archive →</a>
        </p>
      )}
    </>
  );
}

function UpcomingCard({ letter }: { letter: LetterSummary }) {
  return (
    <article class="card">
      <div class="card-head">
        <span class="card-icon" aria-hidden="true">
          {letter.sealed ? "🔒" : "✉️"}
        </span>
        <div>
          <h3 class="card-title">
            {letter.subject}
            {letter.sealed && <span class="badge badge-sealed">sealed</span>}
            {letter.status === "failed" && <span class="badge badge-failed">delivery failed</span>}
          </h3>
          <p class="meta">
            Arrives {letter.deliverAt} · <span class="countdown">{letter.countdown}</span>
          </p>
          {letter.status === "failed" && (
            <p class="error">
              Gave up after {letter.attempts} attempts. Last error: {letter.lastError}
            </p>
          )}
          {letter.status === "scheduled" && letter.attempts > 0 && (
            <p class="meta">
              Delivery attempt {letter.attempts} failed, retrying hourly. Last error: {letter.lastError}
            </p>
          )}
        </div>
      </div>
      <div class="actions">
        {letter.canOpen && (
          <a class="btn" href={`/letters/${letter.id}`}>
            Open
          </a>
        )}
        {letter.canEdit && (
          <a class="btn" href={`/letters/${letter.id}/edit`}>
            Edit
          </a>
        )}
        {letter.status === "failed" && (
          <form method="post" action={`/letters/${letter.id}/retry`}>
            <button class="btn btn-primary" type="submit">
              Retry delivery
            </button>
          </form>
        )}
        <a class="btn btn-danger" href={`/letters/${letter.id}/delete`}>
          Delete
        </a>
      </div>
    </article>
  );
}

function DeliveredCard({ letter }: { letter: LetterSummary }) {
  return (
    <article class="card">
      <div class="card-head">
        <span class="card-icon" aria-hidden="true">
          📬
        </span>
        <div>
          <h3 class="card-title">
            <a href={`/letters/${letter.id}`}>{letter.subject}</a>
          </h3>
          <p class="meta">
            Written {letter.writtenAt} · Delivered {letter.deliveredAt}
          </p>
        </div>
      </div>
    </article>
  );
}

// ---- Write / edit ---------------------------------------------------------------

export interface PresetOption {
  id: string;
  label: string;
  dateText: string;
}

export function LetterFormPage(props: {
  mode: "new" | "edit";
  action: string;
  values: LetterFormValues;
  errors: FormErrors;
  presets: PresetOption[];
  minLocal: string;
  maxLocal: string;
  timeZone: string;
}) {
  const { mode, action, values, errors, presets } = props;
  return (
    <>
      <h1>{mode === "new" ? "Write to your future self" : "Edit letter"}</h1>
      <form method="post" action={action}>
        <div class="field">
          <label for="subject">Subject</label>
          <input id="subject" name="subject" type="text" maxlength={SUBJECT_MAX} required value={values.subject} />
          {errors.subject && <p class="error">{errors.subject}</p>}
        </div>

        <div class="field">
          <label for="body">Your letter</label>
          {/* The leading newline is eaten by the HTML parser, so a letter that starts with one keeps it. */}
          <textarea id="body" name="body" rows={16} maxlength={BODY_MAX} required>
            {"\n" + values.body}
          </textarea>
          <p class="hint">
            Markdown works: <code>**bold**</code>, <code>_italic_</code>, <code># heading</code>,{" "}
            <code>- list</code>, <code>&gt; quote</code>, <code>[link](https://…)</code>
          </p>
          {errors.body && <p class="error">{errors.body}</p>}
        </div>

        <fieldset class="field delivery">
          <legend>Deliver it in</legend>
          <div class="presets">
            {presets.map((preset) => (
              <label class="preset">
                <input type="radio" name="preset" value={preset.id} checked={values.preset === preset.id} />
                <span>
                  {preset.label}
                  <small>{preset.dateText}</small>
                </span>
              </label>
            ))}
            <label class="preset">
              <input type="radio" name="preset" value="custom" id="preset-custom" checked={values.preset === "custom"} />
              <span>
                Custom
                <small>pick below</small>
              </span>
            </label>
          </div>
          <div class="custom-date">
            <label for="deliver_at">Custom date and time ({props.timeZone})</label>
            <input
              type="datetime-local"
              id="deliver_at"
              name="deliver_at"
              value={values.customDate}
              min={props.minLocal}
              max={props.maxLocal}
            />
          </div>
          {errors.deliverAt && <p class="error">{errors.deliverAt}</p>}
        </fieldset>

        <div class="field">
          <label class="check">
            <input type="checkbox" name="sealed" checked={values.sealed} />
            <span>
              <strong>Seal it</strong>
              <span class="hint">
                {" "}
                You won't be able to open or edit it in the app until it's delivered. You can still delete it.
              </span>
            </span>
          </label>
        </div>

        <div class="actions">
          <button class="btn btn-primary" type="submit">
            {mode === "new" ? "Schedule letter" : "Save changes"}
          </button>
          <a class="btn" href="/">
            Cancel
          </a>
        </div>
      </form>
    </>
  );
}

// ---- Reading ------------------------------------------------------------------

export function LetterPage({ letter }: { letter: FullLetter }) {
  return (
    <>
      <article class="letter">
        <p class="eyebrow">Written {letter.writtenAt}</p>
        <h1>{letter.subject}</h1>
        <div class="letter-body" dangerouslySetInnerHTML={{ __html: letter.bodyHtml }} />
      </article>
      <p class="meta">
        {letter.status === "delivered" ? (
          <>Delivered {letter.deliveredAt}</>
        ) : (
          <>
            Arrives {letter.deliverAt} · <span class="countdown">{letter.countdown}</span>
          </>
        )}
      </p>
      <div class="actions">
        <a class="btn" href="/">
          ← All letters
        </a>
        {letter.canEdit && (
          <a class="btn" href={`/letters/${letter.id}/edit`}>
            Edit
          </a>
        )}
        {letter.status !== "delivered" && (
          <a class="btn btn-danger" href={`/letters/${letter.id}/delete`}>
            Delete
          </a>
        )}
      </div>
    </>
  );
}

export function SealedPage({ letter }: { letter: LetterSummary }) {
  return (
    <article class="card sealed">
      <p class="big" aria-hidden="true">
        🔒
      </p>
      <h1>{letter.subject}</h1>
      <p>
        This letter is sealed until <strong>{letter.deliverAt}</strong>.
      </p>
      <p class="countdown">It opens {letter.countdown}.</p>
      <div class="actions">
        <a class="btn" href="/">
          ← All letters
        </a>
      </div>
    </article>
  );
}

export function ArchivePage({ letters }: { letters: FullLetter[] }) {
  return (
    <>
      <h1>Archive</h1>
      <p class="lede">Every delivered letter, newest written first.</p>
      {letters.length === 0 && <p class="empty">No letters have been delivered yet.</p>}
      {letters.map((letter) => (
        <article class="letter" id={letter.id}>
          <p class="eyebrow">
            Written {letter.writtenAt} · Delivered {letter.deliveredAt}
          </p>
          <h1>
            <a href={`/letters/${letter.id}`} class="card-title">
              {letter.subject}
            </a>
          </h1>
          <div class="letter-body" dangerouslySetInnerHTML={{ __html: letter.bodyHtml }} />
        </article>
      ))}
    </>
  );
}

// ---- Delete / messages ----------------------------------------------------------

export function ConfirmDeletePage({ letter }: { letter: LetterSummary }) {
  return (
    <>
      <h1>Delete this letter?</h1>
      <div class="card">
        <h3 class="card-title">{letter.subject}</h3>
        <p class="meta">Scheduled for {letter.deliverAt}</p>
      </div>
      <p>It will be gone for good, and it won't be delivered. This can't be undone.</p>
      <form method="post" action={`/letters/${letter.id}/delete`} class="actions">
        <button class="btn btn-danger" type="submit">
          Delete forever
        </button>
        <a class="btn" href="/">
          Keep it
        </a>
      </form>
    </>
  );
}

export function MessagePage({ title, message }: { title: string; message: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p>{message}</p>
      <div class="actions">
        <a class="btn" href="/">
          ← All letters
        </a>
      </div>
    </>
  );
}
