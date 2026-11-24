// Prints a new LETTER_KEY: base64 of 32 cryptographically random bytes (AES-256).
//
//   npm run gen-key
//   npx wrangler secret put LETTER_KEY      (paste the value when prompted)
//
// Keep a copy in your password manager. If the key is lost, the letters in D1
// can't be decrypted. Don't change it once letters exist (no key rotation yet).
import { webcrypto } from "node:crypto";

const key = webcrypto.getRandomValues(new Uint8Array(32));
console.log(Buffer.from(key).toString("base64"));
