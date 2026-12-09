import { describe, expect, it, vi } from "vitest";
import { AdsApiError, adsFetchJson, redactSecrets } from "./ads-http";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const noSleep = () => Promise.resolve();

describe("adsFetchJson", () => {
  it("devolve o JSON quando dá certo", async () => {
    const f = vi.fn().mockResolvedValue(json(200, { ok: 1 }));
    expect(await adsFetchJson("https://x", {}, { fetchImpl: f, sleep: noSleep })).toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("tenta de novo em 429 e 5xx e depois desiste", async () => {
    const f = vi.fn().mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(503, {})).mockResolvedValue(json(200, { ok: 2 }));
    expect(await adsFetchJson("https://x", {}, { fetchImpl: f, sleep: noSleep })).toEqual({ ok: 2 });
    expect(f).toHaveBeenCalledTimes(3);

    const g = vi.fn().mockImplementation(async () => json(500, { error: { message: "boom" } }));
    await expect(adsFetchJson("https://x", {}, { fetchImpl: g, sleep: noSleep, retries: 2 })).rejects.toMatchObject({ status: 500, retryable: true });
    expect(g).toHaveBeenCalledTimes(3);
  });

  it("limite da Meta (código 17/613) também é repetível", async () => {
    const f = vi.fn().mockResolvedValueOnce(json(400, { error: { code: 17, message: "User request limit reached" } })).mockResolvedValue(json(200, {}));
    await adsFetchJson("https://x", {}, { fetchImpl: f, sleep: noSleep });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("4xx comum não repete e traz a mensagem da plataforma, sem token", async () => {
    const f = vi.fn().mockImplementation(async () => json(400, { error: { code: 100, message: "Invalid access_token=EAAB123secret" } }));
    const err = (await adsFetchJson("https://x", {}, { fetchImpl: f, sleep: noSleep }).catch((e) => e)) as AdsApiError;
    expect(err).toBeInstanceOf(AdsApiError);
    expect(err.retryable).toBe(false);
    expect(err.code).toBe(100);
    expect(err.message).not.toContain("EAAB123secret");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("token expirado da Meta (190) e 401 viram authError", async () => {
    const f = vi.fn().mockResolvedValue(json(400, { error: { code: 190, message: "Error validating access token" } }));
    expect(await adsFetchJson("https://x", {}, { fetchImpl: f, sleep: noSleep }).catch((e) => e.authError)).toBe(true);
    const g = vi.fn().mockResolvedValue(json(401, { error: { message: "UNAUTHENTICATED" } }));
    expect(await adsFetchJson("https://x", {}, { fetchImpl: g, sleep: noSleep }).catch((e) => e.authError)).toBe(true);
  });
});

describe("redactSecrets", () => {
  it("mascara tokens em URL, Bearer e EAA…", () => {
    const s = redactSecrets("GET https://g/x?access_token=abc123&a=1 Bearer ya29.zzz EAABBBCCC111222");
    expect(s).not.toMatch(/abc123|ya29\.zzz|EAABBBCCC111222/);
  });
});
