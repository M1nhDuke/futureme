/** What you're allowed to do with a letter, in one place. */
import type { LetterRow } from "./db";

type PolicyRow = Pick<LetterRow, "status" | "sealed" | "deliver_at">;

/** Sealed letters stay closed until their delivery date; everything else can be opened any time. */
export function canOpen(row: PolicyRow, now: Date): boolean {
  return row.status === "delivered" || row.sealed === 0 || new Date(row.deliver_at).getTime() <= now.getTime();
}

/** Editing shows the content, so it needs canOpen, and delivered letters are final. */
export function canEdit(row: PolicyRow, now: Date): boolean {
  return row.status !== "delivered" && canOpen(row, now);
}

/** Any letter can be deleted until it's delivered (sealed ones too). */
export function canDelete(row: PolicyRow): boolean {
  return row.status !== "delivered";
}
