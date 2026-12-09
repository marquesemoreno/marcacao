import { describe, expect, it, vi } from "vitest";
import {
  buildGoogleAuthorizeUrl,
  exchangeGoogleCode,
  fetchGoogleCampaignMetrics,
  googleConversionDateTime,
  normalizeGoogleCustomerId,
  refreshGoogleAccessToken,
  uploadGoogleClickConversions,
} from "./google-ads";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const noSleep = () => Promise.resolve();
const api = { accessToken: "AT", developerToken: "DEV", version: "v23", loginCustomerId: null as string | null };

describe("identificadores e datas", () => {
  it("customer id com ou sem traços, sempre 10 dígitos", () => {
    expect(normalizeGoogleCustomerId("123-456-7890")).toBe("1234567890");
    expect(normalizeGoogleCustomerId("1234567890")).toBe("1234567890");
    expect(normalizeGoogleCustomerId("12345")).toBeNull();
    expect(normalizeGoogleCustomerId("123/../x")).toBeNull();
  });

  it("hora da conversão no fuso da Bahia (-03:00)", () => {
    expect(googleConversionDateTime(new Date("2026-12-09T17:05:09Z"))).toBe("2026-12-09 14:05:09-03:00");
  });
});

describe("OAuth do Google", () => {
  it("URL pede o escopo adwords, acesso offline e consentimento", () => {
    const u = new URL(buildGoogleAuthorizeUrl({ clientId: "cid", redirectUri: "https://app/cb", state: "S" }));
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/adwords");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("state")).toBe("S");
  });

  it("troca o código e exige refresh token", async () => {
    const f = vi.fn().mockResolvedValue(ok({ access_token: "ya29.a", refresh_token: "1//r", expires_in: 3599 }));
    expect(await exchangeGoogleCode({ code: "c", clientId: "i", clientSecret: "s", redirectUri: "https://app/cb" }, { fetchImpl: f, sleep: noSleep })).toEqual({
      refreshToken: "1//r",
    });
    const body = new URLSearchParams(f.mock.calls[0][1].body);
    expect(body.get("grant_type")).toBe("authorization_code");

    const g = vi.fn().mockResolvedValue(ok({ access_token: "ya29.a" }));
    await expect(exchangeGoogleCode({ code: "c", clientId: "i", clientSecret: "s", redirectUri: "r" }, { fetchImpl: g, sleep: noSleep })).rejects.toThrow(/refresh/);
  });

  it("renova o access token", async () => {
    const f = vi.fn().mockResolvedValue(ok({ access_token: "ya29.novo", expires_in: 3599 }));
    expect(await refreshGoogleAccessToken({ refreshToken: "1//r", clientId: "i", clientSecret: "s" }, { fetchImpl: f, sleep: noSleep })).toBe("ya29.novo");
    expect(new URLSearchParams(f.mock.calls[0][1].body).get("grant_type")).toBe("refresh_token");
  });
});

describe("Google Ads API", () => {
  it("métricas por campanha via GAQL com developer token e login-customer-id", async () => {
    const f = vi.fn().mockResolvedValue(
      ok({ results: [{ campaign: { id: "11", name: "Pesquisa Uro" }, metrics: { impressions: "500", clicks: "25", costMicros: "45670000" } }] }),
    );
    const rows = await fetchGoogleCampaignMetrics({ ...api, loginCustomerId: "9998887776", customerId: "1234567890" }, { fetchImpl: f, sleep: noSleep });
    expect(rows).toEqual([{ id: "11", name: "Pesquisa Uro", impressions: 500, clicks: 25, cost: 45.67 }]);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://googleads.googleapis.com/v23/customers/1234567890/googleAds:search");
    expect(init.headers).toMatchObject({ Authorization: "Bearer AT", "developer-token": "DEV", "login-customer-id": "9998887776" });
    const q = JSON.parse(init.body).query as string;
    expect(q).toMatch(/FROM campaign/);
    expect(q).toMatch(/DURING LAST_30_DAYS/);
  });

  it("sobe conversões de clique com falha parcial por linha", async () => {
    const f = vi.fn().mockResolvedValue(
      ok({
        results: [{ gclid: "g1" }, {}],
        partialFailureError: {
          message: "x",
          details: [{ errors: [{ message: "Click não encontrado", location: { fieldPathElements: [{ fieldName: "conversions", index: 1 }] } }] }],
        },
      }),
    );
    const out = await uploadGoogleClickConversions(
      {
        ...api,
        customerId: "1234567890",
        rows: [
          { gclid: "g1", conversionActionId: "555", occurredAt: new Date("2026-12-09T13:00:00Z"), orderId: "c1" },
          { gclid: "g2", conversionActionId: "555", occurredAt: new Date("2026-12-09T13:00:00Z"), orderId: "c2" },
        ],
      },
      { fetchImpl: f, sleep: noSleep },
    );
    expect(out).toEqual([{ ok: true }, { ok: false, error: "Click não encontrado" }]);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://googleads.googleapis.com/v23/customers/1234567890:uploadClickConversions");
    const body = JSON.parse(init.body);
    expect(body.partialFailure).toBe(true);
    expect(body.conversions[0]).toEqual({
      gclid: "g1",
      conversionAction: "customers/1234567890/conversionActions/555",
      conversionDateTime: "2026-12-09 10:00:00-03:00",
      orderId: "c1",
    });
  });
});
