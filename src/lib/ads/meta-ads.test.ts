import { describe, expect, it, vi } from "vitest";
import { fetchMetaCampaignMetrics, isValidMetaPixelId, normalizeMetaAdAccountId, sendMetaEvents, verifyMetaConnection } from "./meta-ads";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const noSleep = () => Promise.resolve();

describe("identificadores da Meta", () => {
  it("aceita com ou sem act_ e recusa lixo", () => {
    expect(normalizeMetaAdAccountId("123456789")).toBe("act_123456789");
    expect(normalizeMetaAdAccountId(" act_123456789 ")).toBe("act_123456789");
    expect(normalizeMetaAdAccountId("act_12a")).toBeNull();
    expect(normalizeMetaAdAccountId("../me")).toBeNull();
    expect(isValidMetaPixelId("123456789012345")).toBe(true);
    expect(isValidMetaPixelId("12/x")).toBe(false);
  });
});

describe("Meta Marketing API", () => {
  it("confere conta e pixel com o token no cabeçalho, nunca na URL", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok({ name: "Clínica X", currency: "BRL", account_status: 1 })).mockResolvedValueOnce(ok({ name: "Pixel X" }));
    const out = await verifyMetaConnection({ accountId: "act_1", pixelId: "999", token: "SECRET" }, { fetchImpl: f, sleep: noSleep });
    expect(out).toEqual({ accountName: "Clínica X", currency: "BRL", pixelName: "Pixel X" });
    for (const [url, init] of f.mock.calls) {
      expect(String(url)).not.toContain("SECRET");
      expect(init.headers.Authorization).toBe("Bearer SECRET");
    }
    expect(String(f.mock.calls[0][0])).toMatch(/\/act_1\?fields=name%2Ccurrency%2Caccount_status$/);
  });

  it("conta desativada na Meta é recusada", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok({ name: "X", currency: "BRL", account_status: 2 }));
    await expect(verifyMetaConnection({ accountId: "act_1", pixelId: "9", token: "T" }, { fetchImpl: f, sleep: noSleep })).rejects.toThrow(/desativada/);
  });

  it("métricas por campanha dos últimos 30 dias", async () => {
    const f = vi.fn().mockResolvedValue(
      ok({ data: [{ campaign_id: "1", campaign_name: "Vasectomia", impressions: "1000", clicks: "40", spend: "123.45" }, { campaign_id: "2", campaign_name: "Check-up", impressions: "10", clicks: "0", spend: "0" }] }),
    );
    const rows = await fetchMetaCampaignMetrics({ accountId: "act_1", token: "T" }, { fetchImpl: f, sleep: noSleep });
    expect(rows).toEqual([
      { id: "1", name: "Vasectomia", impressions: 1000, clicks: 40, cost: 123.45 },
      { id: "2", name: "Check-up", impressions: 10, clicks: 0, cost: 0 },
    ]);
    const url = new URL(f.mock.calls[0][0]);
    expect(url.pathname).toMatch(/\/act_1\/insights$/);
    expect(url.searchParams.get("level")).toBe("campaign");
    expect(url.searchParams.get("date_preset")).toBe("last_30d");
  });

  it("envia eventos à Conversions API com o token no corpo e o código de teste", async () => {
    const f = vi.fn().mockResolvedValue(ok({ events_received: 2 }));
    const events = [{ event_name: "Lead", event_time: 1, event_id: "a", action_source: "system_generated" as const, user_data: { fbc: "fb.1.1.x" } }];
    expect(await sendMetaEvents({ pixelId: "999", token: "SECRET", events, testEventCode: "TEST1" }, { fetchImpl: f, sleep: noSleep })).toEqual({ received: 2 });
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toMatch(/\/999\/events$/);
    expect(String(url)).not.toContain("SECRET");
    expect(JSON.parse(init.body)).toEqual({ data: events, test_event_code: "TEST1", access_token: "SECRET" });
  });
});
