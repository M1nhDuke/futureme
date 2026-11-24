/**
 * Cloudflare Access verification. Access already blocks everyone but you at the
 * edge; this middleware double-checks the signed JWT that Access adds to every
 * request, so the Worker stays private even if it's reached some other way
 * (a workers.dev URL, a misconfigured route, a disabled Access app).
 *
 * Docs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv, Env } from "./env";

export interface AccessJwk {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

export interface AccessClaims {
  aud: string | string[];
  iss: string;
  exp: number;
  nbf?: number;
  email?: string;
  sub?: string;
}

export interface AccessExpectations {
  teamDomain: string;
  aud: string;
  email: string;
}

const CLOCK_SKEW_SECONDS = 60;
const JWKS_TTL_MS = 60 * 60 * 1000;
const JWKS_MIN_REFRESH_MS = 60 * 1000;

export function accessAuth(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (isDevBypass(c.env, new URL(c.req.url))) return next();

    const token = c.req.header("Cf-Access-Jwt-Assertion");
    if (!token) return c.text("Forbidden", 403);

    try {
      const expected = expectationsFrom(c.env);
      const keys = await getAccessKeys(expected.teamDomain, token);
      await verifyAccessJwt(token, expected, keys);
    } catch (err) {
      console.warn(JSON.stringify({ event: "access_denied", reason: err instanceof Error ? err.message : "unknown" }));
      return c.text("Forbidden", 403);
    }
    return next();
  };
}

/** DEV_BYPASS works only when explicitly enabled AND the request is to localhost (i.e. `wrangler dev`). */
export function isDevBypass(env: Pick<Env, "DEV_BYPASS">, url: URL): boolean {
  if (env.DEV_BYPASS !== "true") return false;
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return true;
  console.warn(JSON.stringify({ event: "dev_bypass_ignored", host: url.hostname }));
  return false;
}

export function expectationsFrom(env: Env): AccessExpectations {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.MY_EMAIL) {
    throw new Error("Access is not configured (ACCESS_TEAM_DOMAIN, ACCESS_AUD, MY_EMAIL)");
  }
  return { teamDomain: normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN), aud: env.ACCESS_AUD, email: env.MY_EMAIL };
}

export function normalizeTeamDomain(value: string): string {
  const withScheme = /^https?:\/\//.test(value) ? value : `https://${value}`;
  return withScheme.replace(/\/+$/, "");
}

/** Verify signature (RS256) and claims. Throws with a short reason on any problem. Pure: keys are passed in. */
export async function verifyAccessJwt(
  token: string,
  expected: AccessExpectations,
  keys: AccessJwk[],
  nowMs = Date.now(),
): Promise<AccessClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];

  const header = decodeJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== "RS256") throw new Error("unexpected alg");
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown signing key");

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlDecode(signatureB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) throw new Error("bad signature");

  const claims = decodeJson<AccessClaims>(payloadB64);
  const nowSeconds = nowMs / 1000;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(expected.aud)) throw new Error("aud mismatch");
  if (claims.iss !== expected.teamDomain) throw new Error("iss mismatch");
  if (typeof claims.exp !== "number" || claims.exp < nowSeconds - CLOCK_SKEW_SECONDS) throw new Error("expired");
  if (typeof claims.nbf === "number" && claims.nbf > nowSeconds + CLOCK_SKEW_SECONDS) throw new Error("not yet valid");
  if (claims.email?.toLowerCase() !== expected.email.toLowerCase()) throw new Error("email mismatch");
  return claims;
}

// Public signing keys, cached per isolate. Refetched hourly, or sooner when an
// unknown kid shows up (Access rotates keys), at most once a minute.
let jwksCache: { teamDomain: string; keys: AccessJwk[]; fetchedAt: number } | undefined;

async function getAccessKeys(teamDomain: string, token?: string): Promise<AccessJwk[]> {
  const now = Date.now();
  const cached = jwksCache?.teamDomain === teamDomain ? jwksCache : undefined;
  if (cached && now - cached.fetchedAt < JWKS_TTL_MS && (!token || hasKid(cached.keys, token))) return cached.keys;
  if (cached && now - cached.fetchedAt < JWKS_MIN_REFRESH_MS) return cached.keys;

  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`could not fetch Access certs (${response.status})`);
  const { keys } = await response.json<{ keys: AccessJwk[] }>();
  jwksCache = { teamDomain, keys, fetchedAt: now };
  return keys;
}

function hasKid(keys: AccessJwk[], token: string): boolean {
  try {
    const { kid } = decodeJson<{ kid?: string }>(token.split(".")[0] ?? "");
    return keys.some((k) => k.kid === kid);
  } catch {
    return true; // malformed token: let verification reject it, no refetch
  }
}

function decodeJson<T>(base64Url: string): T {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(base64Url))) as T;
  } catch {
    throw new Error("malformed token");
  }
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
