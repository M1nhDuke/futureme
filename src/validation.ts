import { resolveDeliveryDate } from "./dates";

export const SUBJECT_MAX = 200;
export const BODY_MAX = 100_000;

/** Raw form values, kept as typed so the form can be re-shown after an error. */
export interface LetterFormValues {
  subject: string;
  body: string;
  preset: string;
  customDate: string;
  sealed: boolean;
}

export interface LetterInput {
  subject: string;
  body: string;
  deliverAt: Date;
  sealed: boolean;
}

export type FormErrors = Partial<Record<"subject" | "body" | "deliverAt", string>>;

export type FormResult = { ok: true; input: LetterInput } | { ok: false; errors: FormErrors; values: LetterFormValues };

export function readLetterForm(form: Record<string, unknown>): LetterFormValues {
  const str = (key: string) => (typeof form[key] === "string" ? (form[key] as string) : "");
  return {
    subject: str("subject").trim(),
    body: str("body").replace(/\r\n?/g, "\n"),
    preset: str("preset"),
    customDate: str("deliver_at"),
    sealed: form["sealed"] === "on",
  };
}

export function validateLetterForm(values: LetterFormValues, now: Date, timeZone: string): FormResult {
  const errors: FormErrors = {};

  if (!values.subject) errors.subject = "Give your letter a subject.";
  else if (values.subject.length > SUBJECT_MAX) errors.subject = `Keep the subject under ${SUBJECT_MAX} characters.`;

  if (!values.body.trim()) errors.body = "Your letter is empty.";
  else if (values.body.length > BODY_MAX) errors.body = `Letters are limited to ${BODY_MAX.toLocaleString("en-US")} characters.`;

  const delivery = resolveDeliveryDate(values.preset, values.customDate, now, timeZone);
  if (!delivery.ok) errors.deliverAt = delivery.error;

  if (Object.keys(errors).length > 0 || !delivery.ok) return { ok: false, errors, values };
  return {
    ok: true,
    input: { subject: values.subject, body: values.body, deliverAt: delivery.date, sealed: values.sealed },
  };
}
