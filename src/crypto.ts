/**
 * Encryption at rest for letter subject + body: AES-256-GCM via WebCrypto.
 *
 * - The key comes from the LETTER_KEY secret: base64 of 32 random bytes
 *   (scripts/generate-key.mjs).
 * - Fresh random IVs are generated every time a letter is written (create AND
 *   edit). Subject and body are separate ciphertexts, and GCM must never reuse
 *   an IV under the same key, so each field gets its own 12-byte IV. The `iv`
 *   column stores both: 24 bytes = subject IV + body IV, base64-encoded.
 * - Additional authenticated data ties each ciphertext to its letter id and
 *   field, so ciphertexts can't be swapped between rows or fields unnoticed.
 */

const KEY_BYTES = 32;
const IV_BYTES = 12;

export interface LetterPlaintext {
  subject: string;
  body: string;
}

export interface LetterCiphertext {
  subject_enc: string;
  body_enc: string;
  iv: string;
}

type EncryptedRow = LetterCiphertext & { id: string };
type Field = "subject" | "body";

export async function importLetterKey(base64Key: string | undefined): Promise<CryptoKey> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64(base64Key ?? "");
  } catch {
    throw new Error("LETTER_KEY is not valid base64");
  }
  if (bytes.length !== KEY_BYTES) {
    throw new Error(`LETTER_KEY must decode to ${KEY_BYTES} bytes (got ${bytes.length})`);
  }
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptLetter(
  key: CryptoKey,
  letterId: string,
  plain: LetterPlaintext,
): Promise<LetterCiphertext> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES * 2));
  return {
    subject_enc: await encryptField(key, letterId, "subject", ivFor(iv, "subject"), plain.subject),
    body_enc: await encryptField(key, letterId, "body", ivFor(iv, "body"), plain.body),
    iv: toBase64(iv),
  };
}

export async function decryptLetter(key: CryptoKey, row: EncryptedRow): Promise<LetterPlaintext> {
  return { subject: await decryptSubject(key, row), body: await decryptBody(key, row) };
}

/** Decrypt only the subject (the letter list never needs the body). */
export function decryptSubject(key: CryptoKey, row: EncryptedRow): Promise<string> {
  return decryptField(key, row, "subject");
}

export function decryptBody(key: CryptoKey, row: EncryptedRow): Promise<string> {
  return decryptField(key, row, "body");
}

async function encryptField(
  key: CryptoKey,
  letterId: string,
  field: Field,
  iv: Uint8Array<ArrayBuffer>,
  plaintext: string,
): Promise<string> {
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(letterId, field) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return toBase64(new Uint8Array(ciphertext));
}

async function decryptField(key: CryptoKey, row: EncryptedRow, field: Field): Promise<string> {
  const ciphertext = field === "subject" ? row.subject_enc : row.body_enc;
  try {
    const iv = fromBase64(row.iv);
    if (iv.length !== IV_BYTES * 2) throw new Error("bad iv length");
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: ivFor(iv, field), additionalData: aad(row.id, field) },
      key,
      fromBase64(ciphertext),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    // Deliberately vague: never include ciphertext or key material in errors.
    throw new Error(`Could not decrypt ${field} of letter ${row.id} (wrong LETTER_KEY or corrupted data)`);
  }
}

function ivFor(iv: Uint8Array<ArrayBuffer>, field: Field): Uint8Array<ArrayBuffer> {
  return field === "subject" ? iv.slice(0, IV_BYTES) : iv.slice(IV_BYTES, IV_BYTES * 2);
}

function aad(letterId: string, field: Field) {
  return new TextEncoder().encode(`futureme:v1:${letterId}:${field}`);
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
