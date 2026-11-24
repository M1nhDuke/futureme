import type { AccessJwk } from "../../src/auth";

/** Must match the test bindings in vitest.config.ts. */
export const TEAM = "https://myteam.cloudflareaccess.com";
export const AUD = "aud-tag-123";
export const MY_EMAIL = "me@example.com";

export interface Signer {
  jwk: AccessJwk;
  sign(claims: Record<string, unknown>, header?: Record<string, unknown>): Promise<string>;
}

/** A stand-in for Cloudflare Access: an RSA key pair that signs JWTs like Access does. */
export async function makeSigner(kid: string): Promise<Signer> {
  const algorithm = {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  };
  const pair = (await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicJwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return {
    jwk: { kid, kty: "RSA", alg: "RS256", n: publicJwk.n!, e: publicJwk.e! },
    async sign(claims, header = { alg: "RS256", kid, typ: "JWT" }) {
      const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
      const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input));
      return `${input}.${b64url(new Uint8Array(signature))}`;
    },
  };
}

export function validClaims(nowSeconds = Math.floor(Date.now() / 1000)) {
  return {
    aud: [AUD],
    iss: TEAM,
    email: MY_EMAIL,
    sub: "user-id",
    iat: nowSeconds - 60,
    nbf: nowSeconds - 60,
    exp: nowSeconds + 3600,
  };
}

export function b64url(data: string | Uint8Array): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
