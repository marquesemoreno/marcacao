import { describe, expect, it } from "vitest";
import { trackingHealth, type TrackingHealthInput } from "./tracking-health";

const now = new Date("2026-12-18T15:00:00Z");
const base: TrackingHealthInput = {
  now,
  conversations: 100,
  withOrigin: 80,
  paidClicksMatched: 0,
  lastPaidClickAt: null,
  conversions: { metaSent: 0, metaFailed: 0, metaLastError: null, googleSent: 0, googleFailed: 0, googleLastError: null },
  adsConnected: { meta: false, google: false },
};
const item = (i: Partial<TrackingHealthInput>, key: string) => trackingHealth({ ...base, ...i }).find((x) => x.key === key);

describe("trackingHealth", () => {
  it("origem identificada: ≥60% ok, 30–59% atenção, <30% erro, sem conversa desligado", () => {
    expect(item({}, "origin")).toMatchObject({ state: "ok", value: "80%" });
    expect(item({ withOrigin: 45 }, "origin")!.state).toBe("atencao");
    expect(item({ withOrigin: 10 }, "origin")!.state).toBe("erro");
    expect(item({ conversations: 0, withOrigin: 0 }, "origin")!.state).toBe("desligado");
  });

  it("clique pago: sem nenhum em 30 dias é desligado; parado há mais de 7 dias com conta de anúncio é atenção", () => {
    expect(item({}, "paid")!.state).toBe("desligado");
    expect(item({ paidClicksMatched: 12, lastPaidClickAt: new Date("2026-12-17T10:00:00Z") }, "paid")).toMatchObject({ state: "ok", value: "12" });
    expect(item({ paidClicksMatched: 3, lastPaidClickAt: new Date("2026-12-01T10:00:00Z"), adsConnected: { meta: true, google: false } }, "paid")!.state).toBe("atencao");
  });

  it("conversões só aparecem com conta de anúncio conectada; recusa vira erro com o motivo", () => {
    expect(item({}, "meta")).toBeUndefined();
    const c = { ...base.conversions, metaSent: 5, metaFailed: 2, metaLastError: "fbc inválido" };
    expect(item({ adsConnected: { meta: true, google: false }, conversions: c }, "meta")).toMatchObject({ state: "erro", value: "5 aceitas · 2 recusadas", hint: expect.stringContaining("fbc inválido") });
    expect(item({ adsConnected: { meta: false, google: true }, conversions: { ...base.conversions, googleSent: 4 } }, "google")).toMatchObject({ state: "ok" });
  });
});
