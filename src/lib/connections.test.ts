import { describe, expect, it } from "vitest";
import { buildConnectionCards, type ConnectionsInput } from "./connections";

const now = new Date("2026-12-18T15:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);

const empty: ConnectionsInput = {
  now,
  whatsapp: null,
  lastInboundWhatsappAt: null,
  instagram: null,
  lastInboundInstagramAt: null,
  bridge: null,
  ads: [],
  health: {},
  platform: { email: false, sms: false },
};
const card = (input: Partial<ConnectionsInput>, key: string) => buildConnectionCards({ ...empty, ...input }).find((c) => c.key === key)!;

describe("buildConnectionCards", () => {
  it("sempre lista as mesmas conexões, na mesma ordem, desligadas quando não há nada", () => {
    const cards = buildConnectionCards(empty);
    expect(cards.map((c) => c.key)).toEqual(["whatsapp", "instagram", "bridge", "meta_ads", "google_ads", "email", "sms"]);
    expect(cards.every((c) => c.state === "desligado")).toBe(true);
  });

  it("WhatsApp oficial ativo: ok, com a última mensagem recebida", () => {
    const c = card({ whatsapp: { mode: "cloud", active: true, phone: "+55 77 9999-0000" }, lastInboundWhatsappAt: hoursAgo(2) }, "whatsapp");
    expect(c.state).toBe("ok");
    expect(c.detail).toContain("API oficial");
    expect(c.lastActivityAt).toEqual(hoursAgo(2));
    expect(c.testable).toBe(true);
  });

  it("WhatsApp pela Evolution: o estado da checagem de 15 min manda", () => {
    const evo = { whatsapp: { mode: "evolution" as const, status: "CONNECTED" as const } };
    expect(card({ ...evo, health: { whatsapp: { state: "down", detail: "conexão: close" } } }, "whatsapp")).toMatchObject({ state: "erro", detail: expect.stringContaining("conexão: close") });
    expect(card({ ...evo, health: { whatsapp: { state: "suspect", detail: "x" } } }, "whatsapp").state).toBe("atencao");
    expect(card({ ...evo, whatsapp: { mode: "evolution", status: "DISCONNECTED" } }, "whatsapp").state).toBe("erro");
  });

  it("Instagram: token perto de vencer é atenção; desligado no Chat é desligado", () => {
    expect(card({ instagram: { active: true, username: "uro", tokenExpiresAt: hoursAgo(-24 * 3) } }, "instagram").state).toBe("atencao");
    expect(card({ instagram: { active: true, username: "uro", tokenExpiresAt: hoursAgo(-24 * 40) } }, "instagram")).toMatchObject({ state: "ok", detail: expect.stringContaining("@uro") });
    expect(card({ instagram: { active: false, username: "uro", tokenExpiresAt: null } }, "instagram").state).toBe("desligado");
  });

  it("Ponte: última checagem falhou é erro", () => {
    expect(card({ bridge: { active: true, lastCheckedAt: hoursAgo(1), lastCheckOk: false } }, "bridge").state).toBe("erro");
    expect(card({ bridge: { active: true, lastCheckedAt: hoursAgo(1), lastCheckOk: true } }, "bridge")).toMatchObject({ state: "ok", lastActivityAt: hoursAgo(1) });
  });

  it("Anúncios: ERROR mostra o erro, PENDING é atenção, sincronização velha é atenção", () => {
    const meta = { provider: "META_ADS" as const, accountName: "Uro", lastError: null, lastSyncAt: hoursAgo(3) };
    expect(card({ ads: [{ ...meta, status: "ACTIVE" }] }, "meta_ads").state).toBe("ok");
    expect(card({ ads: [{ ...meta, status: "ERROR", lastError: "token recusado" }] }, "meta_ads")).toMatchObject({ state: "erro", detail: expect.stringContaining("token recusado") });
    expect(card({ ads: [{ ...meta, provider: "GOOGLE_ADS", status: "PENDING" }] }, "google_ads").state).toBe("atencao");
    expect(card({ ads: [{ ...meta, status: "ACTIVE", lastSyncAt: hoursAgo(72) }] }, "meta_ads").state).toBe("atencao");
  });

  it("E-mail e SMS são da plataforma: só leitura, sem link nem teste", () => {
    const c = card({ platform: { email: true, sms: false } }, "email");
    expect(c).toMatchObject({ state: "ok", href: null, testable: false });
    expect(card({ platform: { email: true, sms: false } }, "sms").state).toBe("desligado");
  });
});
