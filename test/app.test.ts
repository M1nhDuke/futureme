// End-to-end tests through the real Worker (Access check, routes, D1, crypto).
// Cloudflare Access is simulated: requests carry a JWT signed by a test key, and
// the certs fetch is stubbed (the Worker runs in the same isolate as the tests).
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptLetter, importLetterKey } from "../src/crypto";
import { getLetter, insertLetter, listAll } from "../src/db";
import { TEAM, makeSigner, validClaims, type Signer } from "./helpers/access";

const ORIGIN = "https://letters.example.com";
let signer: Signer;
let token: string;

beforeAll(async () => {
  signer = await makeSigner("app-test-key");
});

beforeEach(async () => {
  await env.DB.exec("DELETE FROM letters");
  token = await signer.sign(validClaims());
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [signer.jwk] });
    throw new Error(`Unexpected outbound fetch: ${url}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function get(path: string, jwt: string | null = token) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {},
    redirect: "manual",
  });
}

function post(path: string, form: Record<string, string>, origin = ORIGIN) {
  return exports.default.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Cf-Access-Jwt-Assertion": token,
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form).toString(),
    redirect: "manual",
  });
}

async function createLetter(form: Partial<Record<string, string>> = {}): Promise<string> {
  const response = await post("/letters", {
    subject: "Hello future me",
    body: "Did you **finish** it?",
    preset: "1y",
    deliver_at: "",
    ...form,
  } as Record<string, string>);
  expect(response.status).toBe(303);
  const rows = await listAll(env.DB);
  return rows[rows.length - 1]!.id;
}

describe("access control", () => {
  it("returns 403 for every route without a valid Access JWT", async () => {
    const otherEmail = await signer.sign({ ...validClaims(), email: "someone@else.com" });
    for (const jwt of [null, "eyJhbGciOiJub25lIn0.e30.", otherEmail]) {
      for (const path of ["/", "/new", "/archive", "/export", "/letters/abc", "/static/app.css"]) {
        const response = await get(path, jwt);
        expect(response.status, `${path} with ${jwt ? "bad" : "no"} token`).toBe(403);
        await response.body?.cancel();
      }
    }
  });

  it("serves pages with a valid JWT, with strict privacy headers", async () => {
    const response = await get("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Letters to your future self");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("blocks cross-site form posts (CSRF)", async () => {
    const response = await post("/letters", { subject: "x", body: "y", preset: "1y" }, "https://evil.example");
    expect(response.status).toBe(403);
    expect(await listAll(env.DB)).toHaveLength(0);
  });
});

describe("letters", () => {
  it("creates an encrypted letter, lists it with the body hidden, opens it, and exports it", async () => {
    const id = await createLetter();

    const row = (await getLetter(env.DB, id))!;
    expect(row.status).toBe("scheduled");
    expect(JSON.stringify(row)).not.toContain("Hello future me");

    const home = await (await get("/")).text();
    expect(home).toContain("Hello future me");
    expect(home).not.toContain("finish");

    const page = await (await get(`/letters/${id}`)).text();
    expect(page).toContain("Did you <strong>finish</strong> it?");

    const exported = await get("/export");
    expect(exported.headers.get("Content-Disposition")).toMatch(/attachment; filename="futureme-export-.+\.json"/);
    const json = await exported.json<{ letters: { id: string; subject: string; body: string }[] }>();
    expect(json.letters).toEqual([expect.objectContaining({ id, subject: "Hello future me", body: "Did you **finish** it?" })]);
  });

  it("rejects an invalid form with 400 and keeps what was typed", async () => {
    const response = await post("/letters", {
      subject: "Kept subject",
      body: "Kept body",
      preset: "custom",
      deliver_at: "2020-01-01T09:00",
    });
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toContain("must be in the future");
    expect(html).toContain('value="Kept subject"');
    expect(html).toContain("Kept body");
    expect(await listAll(env.DB)).toHaveLength(0);
  });

  it("edits a letter, re-encrypting with fresh IVs", async () => {
    const id = await createLetter();
    const before = (await getLetter(env.DB, id))!;

    const editForm = await get(`/letters/${id}/edit`);
    expect(editForm.status).toBe(200);
    expect(await editForm.text()).toContain("Did you **finish** it?");

    const response = await post(`/letters/${id}`, {
      subject: "New subject",
      body: "New body",
      preset: "custom",
      deliver_at: "2040-06-01T09:00",
    });
    expect(response.status).toBe(303);

    const after = (await getLetter(env.DB, id))!;
    expect(after.iv).not.toBe(before.iv);
    expect(after.deliver_at).toBe("2040-06-01T09:00:00.000Z");
    expect(await (await get(`/letters/${id}`)).text()).toContain("New body");
  });

  it("keeps sealed letters closed until delivery, but still deletable", async () => {
    const id = await createLetter({ sealed: "on" });

    const page = await get(`/letters/${id}`);
    const html = await page.text();
    expect(html).toContain("sealed until");
    expect(html).not.toContain("finish");

    const edit = await get(`/letters/${id}/edit`);
    expect(edit.status).toBe(403);
    await edit.body?.cancel();

    const sneakyEdit = await post(`/letters/${id}`, { subject: "x", body: "y", preset: "1y" });
    expect(sneakyEdit.status).toBe(403);
    await sneakyEdit.body?.cancel();

    const confirm = await get(`/letters/${id}/delete`);
    expect(await confirm.text()).toContain("Delete forever");
    expect((await post(`/letters/${id}/delete`, {})).status).toBe(303);
    expect(await getLetter(env.DB, id)).toBeNull();
  });

  it("shows delivered letters in the archive and keeps them read-only", async () => {
    const key = await importLetterKey(env.LETTER_KEY);
    const id = crypto.randomUUID();
    await insertLetter(env.DB, {
      id,
      ...(await encryptLetter(key, id, { subject: "Old letter", body: "Hello from **2025**" })),
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
      deliver_at: "2026-01-01T00:00:00.000Z",
      sealed: 1,
      status: "delivered",
      delivered_at: "2026-01-01T00:05:00.000Z",
      attempts: 1,
      last_attempt_at: "2026-01-01T00:05:00.000Z",
      last_error: null,
    });

    const archive = await (await get("/archive")).text();
    expect(archive).toContain("Old letter");
    expect(archive).toContain("Hello from <strong>2025</strong>");

    const edit = await get(`/letters/${id}/edit`);
    expect(edit.status).toBe(403);
    await edit.body?.cancel();

    const del = await post(`/letters/${id}/delete`, {});
    expect(del.status).toBe(404);
    await del.body?.cancel();
    expect(await getLetter(env.DB, id)).not.toBeNull();
  });
});
