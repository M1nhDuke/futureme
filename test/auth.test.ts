import { beforeAll, describe, expect, it } from "vitest";
import { isDevBypass, normalizeTeamDomain, verifyAccessJwt } from "../src/auth";
import { AUD, MY_EMAIL, TEAM, b64url, makeSigner, validClaims, type Signer } from "./helpers/access";

const EXPECTED = { teamDomain: TEAM, aud: AUD, email: MY_EMAIL };
const NOW_MS = Date.UTC(2027, 0, 1, 12, 0, 0);
const nowSeconds = NOW_MS / 1000;
const goodClaims = () => validClaims(nowSeconds);

let signer: Signer;
let forger: Signer;
beforeAll(async () => {
  signer = await makeSigner("key-1");
  forger = await makeSigner("key-1"); // same kid, different private key
});

describe("verifyAccessJwt", () => {
  it("accepts a valid token for my email (case-insensitive)", async () => {
    const token = await signer.sign({ ...goodClaims(), email: "Me@Example.com" });
    await expect(verifyAccessJwt(token, EXPECTED, [signer.jwk], NOW_MS)).resolves.toMatchObject({ sub: "user-id" });
  });

  it("accepts aud as a plain string too", async () => {
    const token = await signer.sign({ ...goodClaims(), aud: AUD });
    await expect(verifyAccessJwt(token, EXPECTED, [signer.jwk], NOW_MS)).resolves.toBeTruthy();
  });

  it.each([
    ["aud mismatch", { aud: ["someone-elses-app"] }],
    ["iss mismatch", { iss: "https://evil.cloudflareaccess.com" }],
    ["email mismatch", { email: "someone@else.com" }],
    ["email mismatch", { email: undefined }], // e.g. a service token
    ["expired", { exp: nowSeconds - 3600 }],
    ["not yet valid", { nbf: nowSeconds + 3600 }],
  ])("rejects: %s", async (reason, override) => {
    const token = await signer.sign({ ...goodClaims(), ...override });
    await expect(verifyAccessJwt(token, EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow(reason);
  });

  it("rejects a token signed by another key", async () => {
    const token = await forger.sign(goodClaims());
    await expect(verifyAccessJwt(token, EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow("bad signature");
  });

  it("rejects a tampered payload", async () => {
    const [header, , signature] = (await signer.sign(goodClaims())).split(".");
    const forgedPayload = b64url(JSON.stringify({ ...goodClaims(), email: "someone@else.com" }));
    const token = `${header}.${forgedPayload}.${signature}`;
    await expect(verifyAccessJwt(token, EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow("bad signature");
  });

  it("rejects an unknown kid, alg=none, and garbage", async () => {
    const unknownKid = await signer.sign(goodClaims(), { alg: "RS256", kid: "key-2" });
    await expect(verifyAccessJwt(unknownKid, EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow("unknown signing key");

    const unsigned = `${b64url(JSON.stringify({ alg: "none", kid: "key-1" }))}.${b64url(JSON.stringify(goodClaims()))}.`;
    await expect(verifyAccessJwt(unsigned, EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow("unexpected alg");

    await expect(verifyAccessJwt("not-a-jwt", EXPECTED, [signer.jwk], NOW_MS)).rejects.toThrow("malformed");
  });
});

describe("DEV_BYPASS", () => {
  it("only applies to localhost when explicitly enabled", () => {
    expect(isDevBypass({ DEV_BYPASS: "true" }, new URL("http://localhost:8787/"))).toBe(true);
    expect(isDevBypass({ DEV_BYPASS: "true" }, new URL("http://127.0.0.1:8787/"))).toBe(true);
    expect(isDevBypass({ DEV_BYPASS: undefined }, new URL("http://localhost:8787/"))).toBe(false);
    expect(isDevBypass({ DEV_BYPASS: "1" }, new URL("http://localhost:8787/"))).toBe(false);
  });

  it("is ignored on any real hostname, even if set by mistake", () => {
    expect(isDevBypass({ DEV_BYPASS: "true" }, new URL("https://letters.example.com/"))).toBe(false);
    expect(isDevBypass({ DEV_BYPASS: "true" }, new URL("https://futureme.someone.workers.dev/"))).toBe(false);
  });
});

describe("normalizeTeamDomain", () => {
  it("accepts the domain with or without scheme / trailing slash", () => {
    expect(normalizeTeamDomain("myteam.cloudflareaccess.com")).toBe(TEAM);
    expect(normalizeTeamDomain(`${TEAM}/`)).toBe(TEAM);
  });
});
