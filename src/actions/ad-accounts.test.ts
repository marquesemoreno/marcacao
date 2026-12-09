import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  clinic: { findUnique: vi.fn() },
  adAccountConnection: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  adSyncLog: { findMany: vi.fn(), create: vi.fn() },
}));
const session = vi.hoisted(() => ({ requireClinicManager: vi.fn() }));
const meta = vi.hoisted(() => ({ verifyMetaConnection: vi.fn() }));
const google = vi.hoisted(() => ({ verifyGoogleCustomer: vi.fn() }));
const accounts = vi.hoisted(() => ({ syncConnectionMetrics: vi.fn(), googleApiAuthFor: vi.fn(), logAdSync: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => session);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/token-crypto", () => ({ encryptToken: (v: string) => `enc:${v}`, decryptToken: (v: string) => v.replace(/^enc:/, "") }));
vi.mock("@/lib/ads/meta-ads", async (orig) => ({ ...(await orig<typeof import("@/lib/ads/meta-ads")>()), ...meta }));
vi.mock("@/lib/ads/google-ads", async (orig) => ({ ...(await orig<typeof import("@/lib/ads/google-ads")>()), ...google }));
vi.mock("@/lib/ads/ad-accounts-server", async (orig) => ({ ...(await orig<typeof import("@/lib/ads/ad-accounts-server")>()), ...accounts }));
vi.mock("server-only", () => ({}));

import { connectMetaAds, disconnectAdAccount, getAdAccountsView, saveGoogleAdsAccount } from "./ad-accounts";

beforeEach(() => {
  vi.clearAllMocks();
  session.requireClinicManager.mockResolvedValue({ clinicId: "clinic-a", userId: "u1" });
  db.clinic.findUnique.mockResolvedValue({ cnpj: "11222333000181" });
  db.adSyncLog.findMany.mockResolvedValue([]);
  db.adAccountConnection.upsert.mockResolvedValue({ id: "k1", clinicId: "clinic-a", provider: "META_ADS" });
  accounts.syncConnectionMetrics.mockResolvedValue({ ok: true, count: 0 });
});

describe("contas de anúncio da clínica", () => {
  it("a tela nunca recebe token nem refresh token", async () => {
    db.adAccountConnection.findMany.mockResolvedValue([
      {
        provider: "META_ADS",
        status: "ACTIVE",
        accountId: "act_1",
        accountName: "X",
        currency: "BRL",
        pixelId: "9",
        loginCustomerId: null,
        conversionActionScheduled: null,
        conversionActionAttended: null,
        accessToken: "enc:SECRET",
        refreshToken: "enc:RSECRET",
        tokenHint: "••••CRET",
        onlyWithConsent: false,
        lastError: null,
        lastSyncAt: null,
        metrics: [],
      },
    ]);
    const view = await getAdAccountsView();
    expect(JSON.stringify(view)).not.toMatch(/SECRET"|enc:/);
    expect(view.meta).toMatchObject({ accountId: "act_1", tokenHint: "••••CRET" });
    expect(db.adAccountConnection.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { clinicId: "clinic-a" } }));
  });

  it("conecta a Meta: confere na plataforma, guarda cifrado na clínica da sessão", async () => {
    meta.verifyMetaConnection.mockResolvedValue({ accountName: "Conta", currency: "BRL", pixelName: "P" });
    await connectMetaAds({ accountId: "123456789", pixelId: "987654321", token: "  EAAtoken0123456789ABCD  " });
    expect(meta.verifyMetaConnection).toHaveBeenCalledWith({ accountId: "act_123456789", pixelId: "987654321", token: "EAAtoken0123456789ABCD" });
    const arg = db.adAccountConnection.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ clinicId_provider: { clinicId: "clinic-a", provider: "META_ADS" } });
    expect(arg.create).toMatchObject({ clinicId: "clinic-a", accessToken: "enc:EAAtoken0123456789ABCD", tokenHint: "••••ABCD", status: "ACTIVE" });
    expect(accounts.syncConnectionMetrics).toHaveBeenCalled();
  });

  it("recusa ids inválidos sem chamar a Meta", async () => {
    await expect(connectMetaAds({ accountId: "abc", pixelId: "1", token: "EAAxxxxxxxxxxxxxxxxxxxxxx" })).rejects.toThrow();
    expect(meta.verifyMetaConnection).not.toHaveBeenCalled();
  });

  it("clínica demo não conecta conta real", async () => {
    db.clinic.findUnique.mockResolvedValue({ cnpj: "00.000.000/0001-00" });
    await expect(connectMetaAds({ accountId: "123456789", pixelId: "987654321", token: "EAAxxxxxxxxxxxxxxxxxxxxxx" })).rejects.toThrow(/demonstração/);
  });

  it("só gestão mexe nas contas", async () => {
    session.requireClinicManager.mockRejectedValue(new Error("Acesso restrito à gestão da clínica"));
    await expect(getAdAccountsView()).rejects.toThrow(/gestão/);
    await expect(disconnectAdAccount("META_ADS")).rejects.toThrow(/gestão/);
    expect(db.adAccountConnection.deleteMany).not.toHaveBeenCalled();
  });

  it("Google: só salva conta depois do OAuth, e confere o customer id", async () => {
    db.adAccountConnection.findUnique.mockResolvedValue(null);
    await expect(saveGoogleAdsAccount({ customerId: "123-456-7890", loginCustomerId: "", scheduledActionId: "1", attendedActionId: "" })).rejects.toThrow(/Conecte/);

    db.adAccountConnection.findUnique.mockResolvedValue({ id: "g1", clinicId: "clinic-a", provider: "GOOGLE_ADS", refreshToken: "enc:r", loginCustomerId: null });
    accounts.googleApiAuthFor.mockResolvedValue({ accessToken: "a", developerToken: "d", version: "v23", loginCustomerId: null });
    google.verifyGoogleCustomer.mockResolvedValue({ accountName: "Uro", currency: "BRL" });
    db.adAccountConnection.update.mockResolvedValue({ id: "g1" });
    await saveGoogleAdsAccount({ customerId: "123-456-7890", loginCustomerId: "", scheduledActionId: "555", attendedActionId: "" });
    expect(db.adAccountConnection.update).toHaveBeenCalledWith({
      where: { id: "g1" },
      data: expect.objectContaining({ accountId: "1234567890", conversionActionScheduled: "555", conversionActionAttended: null, status: "ACTIVE" }),
    });
  });

  it("desconecta só a conta da clínica da sessão", async () => {
    db.adAccountConnection.findUnique.mockResolvedValue({ id: "k1", provider: "META_ADS", refreshToken: null });
    db.adAccountConnection.deleteMany.mockResolvedValue({ count: 1 });
    await disconnectAdAccount("META_ADS");
    expect(db.adAccountConnection.deleteMany).toHaveBeenCalledWith({ where: { clinicId: "clinic-a", provider: "META_ADS" } });
  });
});
