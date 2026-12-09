import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  adConversion: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  adAccountConnection: { findMany: vi.fn(), update: vi.fn() },
  adSyncLog: { create: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/lead-outcomes-server", () => ({ computeOutcomes: vi.fn() }));
vi.mock("@/lib/token-crypto", () => ({ decryptToken: (v: string) => v.replace(/^enc:/, "") }));

import { sendGoogleConversions, sendMetaConversions } from "./ad-conversions-server";

const NOW = new Date("2026-12-09T15:00:00Z");
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function conv(id: string, clinicId: string, o: { kind?: string; fbclid?: string; gclid?: string; consent?: boolean } = {}) {
  return {
    id,
    kind: o.kind ?? "SCHEDULED",
    occurredAt: new Date("2026-12-09T12:00:00Z"),
    adClick: {
      fbclid: o.fbclid ?? null,
      gclid: o.gclid ?? null,
      createdAt: new Date("2026-12-08T12:00:00Z"),
      conversationId: `conv-${id}`,
      conversation: {
        clinicId,
        contact: { clinicProfiles: o.consent ? [{ clinicId, marketingConsentAt: new Date() }] : [] },
      },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("META_CAPI_PIXEL_ID", "");
  vi.stubEnv("META_CAPI_ACCESS_TOKEN", "");
  vi.stubEnv("META_CAPI_EVENT_SCHEDULED", "Lead");
  db.adAccountConnection.findMany.mockResolvedValue([]);
  db.adSyncLog.create.mockResolvedValue({});
});

describe("Meta Conversions API por clínica", () => {
  it("usa o pixel e o token da clínica conectada; sem conexão nem env, não envia", async () => {
    db.adConversion.findMany.mockResolvedValue([conv("a", "c1", { fbclid: "F1" }), conv("b", "c2", { fbclid: "F2" })]);
    db.adAccountConnection.findMany.mockResolvedValue([
      { id: "k1", clinicId: "c1", provider: "META_ADS", status: "ACTIVE", pixelId: "PX1", accessToken: "enc:TOKEN1", onlyWithConsent: false },
    ]);
    const f = vi.fn().mockImplementation(async () => ok({ events_received: 1 }));
    const out = await sendMetaConversions(NOW, f);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toMatch(/\/PX1\/events$/);
    const body = JSON.parse(init.body);
    expect(body.access_token).toBe("TOKEN1");
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ event_name: "Lead", event_id: "conv-a:SCHEDULED", action_source: "system_generated" });
    expect(Object.keys(body.data[0].user_data)).toEqual(["fbc"]);
    expect(db.adConversion.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } }, data: { metaSentAt: NOW } });
    expect(db.adSyncLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ clinicId: "c1", provider: "META_ADS", kind: "CONVERSIONS", ok: true, count: 1 }) });
    expect(out.sent).toBe(1);
  });

  it("clínica sem conexão continua usando a conta do ambiente (Urolaser)", async () => {
    vi.stubEnv("META_CAPI_PIXEL_ID", "ENVPX");
    vi.stubEnv("META_CAPI_ACCESS_TOKEN", "ENVTOKEN");
    db.adConversion.findMany.mockResolvedValue([conv("a", "c9", { fbclid: "F1" })]);
    const f = vi.fn().mockImplementation(async () => ok({ events_received: 1 }));
    await sendMetaConversions(NOW, f);
    expect(String(f.mock.calls[0][0])).toMatch(/\/ENVPX\/events$/);
    expect(JSON.parse(f.mock.calls[0][1].body).access_token).toBe("ENVTOKEN");
  });

  it("com 'só com consentimento', fica de fora quem não consentiu", async () => {
    db.adConversion.findMany.mockResolvedValue([conv("a", "c1", { fbclid: "F1", consent: true }), conv("b", "c1", { fbclid: "F2" })]);
    db.adAccountConnection.findMany.mockResolvedValue([
      { id: "k1", clinicId: "c1", provider: "META_ADS", status: "ACTIVE", pixelId: "PX1", accessToken: "enc:T", onlyWithConsent: true },
    ]);
    const f = vi.fn().mockImplementation(async () => ok({ events_received: 1 }));
    await sendMetaConversions(NOW, f);
    expect(JSON.parse(f.mock.calls[0][1].body).data.map((e: { event_id: string }) => e.event_id)).toEqual(["conv-a:SCHEDULED"]);
  });

  it("token recusado (190) marca a conexão com erro e não grava erro nas conversões", async () => {
    db.adConversion.findMany.mockResolvedValue([conv("a", "c1", { fbclid: "F1" })]);
    db.adAccountConnection.findMany.mockResolvedValue([
      { id: "k1", clinicId: "c1", provider: "META_ADS", status: "ACTIVE", pixelId: "PX1", accessToken: "enc:T", onlyWithConsent: false },
    ]);
    const f = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ error: { code: 190, message: "expired" } }), { status: 400 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await sendMetaConversions(NOW, f);
    expect(db.adAccountConnection.update).toHaveBeenCalledWith({ where: { id: "k1" }, data: expect.objectContaining({ status: "ERROR" }) });
    expect(db.adConversion.updateMany).not.toHaveBeenCalled();
  });

  it("evento recusado (4xx comum) grava o erro e não repete", async () => {
    db.adConversion.findMany.mockResolvedValue([conv("a", "c1", { fbclid: "F1" })]);
    db.adAccountConnection.findMany.mockResolvedValue([
      { id: "k1", clinicId: "c1", provider: "META_ADS", status: "ACTIVE", pixelId: "PX1", accessToken: "enc:T", onlyWithConsent: false },
    ]);
    const f = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ error: { code: 100, message: "Invalid parameter" } }), { status: 400 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await sendMetaConversions(NOW, f);
    expect(db.adConversion.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } }, data: { metaError: expect.stringContaining("Invalid parameter") } });
  });
});

describe("Google Ads: conversões offline pela API", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_ADS_CLIENT_ID", "cid");
    vi.stubEnv("GOOGLE_ADS_CLIENT_SECRET", "cs");
    vi.stubEnv("GOOGLE_ADS_DEVELOPER_TOKEN", "DEV");
  });

  it("sobe por clínica com a ação de cada tipo e grava o resultado por linha", async () => {
    db.adConversion.findMany.mockResolvedValue([
      conv("a", "c1", { gclid: "G1" }),
      conv("b", "c1", { gclid: "G2", kind: "ATTENDED" }),
      conv("c", "c1", { gclid: "G3" }),
    ]);
    db.adAccountConnection.findMany.mockResolvedValue([
      {
        id: "g1",
        clinicId: "c1",
        provider: "GOOGLE_ADS",
        status: "ACTIVE",
        accountId: "1234567890",
        loginCustomerId: null,
        refreshToken: "enc:1//r",
        conversionActionScheduled: "555",
        conversionActionAttended: null,
        onlyWithConsent: false,
      },
    ]);
    const f = vi
      .fn()
      .mockResolvedValueOnce(ok({ access_token: "ya29.x" }))
      .mockResolvedValueOnce(
        ok({
          results: [{}, {}],
          partialFailureError: { details: [{ errors: [{ message: "gclid inválido", location: { fieldPathElements: [{ fieldName: "conversions", index: 1 }] } }] }] },
        }),
      );
    const out = await sendGoogleConversions(NOW, f);
    // ATTENDED sem ação configurada não vai.
    const body = JSON.parse(f.mock.calls[1][1].body);
    expect(body.conversions.map((c: { gclid: string }) => c.gclid)).toEqual(["G1", "G3"]);
    expect(body.conversions[0].orderId).toBe("a");
    expect(db.adConversion.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a"] } }, data: { googleSentAt: NOW } });
    expect(db.adConversion.update).toHaveBeenCalledWith({ where: { id: "c" }, data: { googleError: "gclid inválido" } });
    expect(out).toMatchObject({ sent: 1, failed: 1 });
  });

  it("sem developer token, não chama o Google", async () => {
    vi.stubEnv("GOOGLE_ADS_DEVELOPER_TOKEN", "");
    const f = vi.fn();
    expect(await sendGoogleConversions(NOW, f)).toMatchObject({ sent: 0 });
    expect(f).not.toHaveBeenCalled();
  });
});
