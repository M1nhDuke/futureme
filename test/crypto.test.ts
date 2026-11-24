import { beforeAll, describe, expect, it } from "vitest";
import { decryptLetter, decryptSubject, encryptLetter, fromBase64, importLetterKey, toBase64 } from "../src/crypto";

const newKeyBase64 = () => toBase64(crypto.getRandomValues(new Uint8Array(32)));
const plain = {
  subject: "Hello, future me 👋",
  body: "Dear me,\n\n**Remember** this: ünïcödé, 日本語, emoji 🌱\n\n" + "A long paragraph. ".repeat(5_000),
};

let key: CryptoKey;
beforeAll(async () => {
  key = await importLetterKey(newKeyBase64());
});

describe("letter encryption", () => {
  it("round-trips subject and body (unicode, long text)", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    expect(await decryptLetter(key, { id: "letter-1", ...encrypted })).toEqual(plain);
  });

  it("can decrypt just the subject", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    expect(await decryptSubject(key, { id: "letter-1", ...encrypted })).toBe(plain.subject);
  });

  it("round-trips empty strings", async () => {
    const encrypted = await encryptLetter(key, "letter-1", { subject: "", body: "" });
    expect(await decryptLetter(key, { id: "letter-1", ...encrypted })).toEqual({ subject: "", body: "" });
  });

  it("stores ciphertext, not plaintext", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    const stored = atob(encrypted.subject_enc) + atob(encrypted.body_enc);
    expect(stored).not.toContain("Hello");
    expect(stored).not.toContain("Remember");
  });

  it("uses a fresh IV on every write, and different IVs for subject and body", async () => {
    const a = await encryptLetter(key, "letter-1", plain);
    const b = await encryptLetter(key, "letter-1", plain);
    expect(a.iv).not.toBe(b.iv);
    expect(a.subject_enc).not.toBe(b.subject_enc);
    expect(a.body_enc).not.toBe(b.body_enc);

    const iv = fromBase64(a.iv);
    expect(iv).toHaveLength(24);
    expect(iv.slice(0, 12)).not.toEqual(iv.slice(12));
  });

  it("fails cleanly with the wrong key", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    const otherKey = await importLetterKey(newKeyBase64());
    await expect(decryptLetter(otherKey, { id: "letter-1", ...encrypted })).rejects.toThrow(/Could not decrypt/);
  });

  it("detects tampering", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    const bytes = fromBase64(encrypted.body_enc);
    bytes[0]! ^= 1;
    const tampered = { id: "letter-1", ...encrypted, body_enc: toBase64(bytes) };
    await expect(decryptLetter(key, tampered)).rejects.toThrow(/Could not decrypt body/);
  });

  it("binds ciphertext to its letter id and field", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    await expect(decryptLetter(key, { id: "letter-2", ...encrypted })).rejects.toThrow(/Could not decrypt/);

    const swapped = { id: "letter-1", ...encrypted, subject_enc: encrypted.body_enc, body_enc: encrypted.subject_enc };
    await expect(decryptLetter(key, swapped)).rejects.toThrow(/Could not decrypt/);
  });

  it("never puts plaintext in error messages", async () => {
    const encrypted = await encryptLetter(key, "letter-1", plain);
    const otherKey = await importLetterKey(newKeyBase64());
    const error = await decryptLetter(otherKey, { id: "letter-1", ...encrypted }).catch((e: Error) => e);
    expect(String(error)).not.toContain("Hello");
  });
});

describe("importLetterKey", () => {
  it("requires exactly 32 bytes", async () => {
    await expect(importLetterKey(toBase64(new Uint8Array(16)))).rejects.toThrow(/32 bytes/);
    await expect(importLetterKey(toBase64(new Uint8Array(33)))).rejects.toThrow(/32 bytes/);
  });

  it("rejects missing or non-base64 keys", async () => {
    await expect(importLetterKey(undefined)).rejects.toThrow(/32 bytes/);
    await expect(importLetterKey("not base64!!")).rejects.toThrow(/base64/);
  });
});
