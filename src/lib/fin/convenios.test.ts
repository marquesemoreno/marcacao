import { describe, expect, it } from "vitest";
import { convenioDueDate, summarizeConvenios, type ConvenioReceivable } from "./convenios";

const row = (o: Partial<ConvenioReceivable> = {}): ConvenioReceivable => ({
  convenio: "Unimed",
  emissao: "2026-10-01",
  vencimento: "2026-10-31",
  prazoDias: null,
  apresentadoCentavos: 100_000,
  recebidoCentavos: 0,
  quitadoEm: null,
  glosaInformadaCentavos: null,
  ...o,
});
const hoje = "2026-12-09";

describe("convenioDueDate", () => {
  it("usa o prazo do contrato a partir da emissão quando cadastrado", () => {
    expect(convenioDueDate(row({ prazoDias: 45 }))).toBe("2026-11-15");
  });
  it("sem prazo cadastrado usa o vencimento da parcela", () => {
    expect(convenioDueDate(row())).toBe("2026-10-31");
  });
});

describe("summarizeConvenios", () => {
  it("aberto dentro do prazo não é atraso", () => {
    const [u] = summarizeConvenios([row({ vencimento: "2026-12-20" })], hoje).convenios;
    expect(u).toMatchObject({ noPrazoCentavos: 100_000, atrasadoCentavos: 0 });
  });

  it("aberto vencido cai na faixa de idade pelo prazo do contrato", () => {
    const [u] = summarizeConvenios([row({ recebidoCentavos: 20_000 })], hoje).convenios; // venceu 31/10: 39 dias
    expect(u.atrasadoCentavos).toBe(80_000);
    expect(u.faixas).toEqual([
      { faixa: "1–30", centavos: 0 },
      { faixa: "31–60", centavos: 80_000 },
      { faixa: "61–90", centavos: 0 },
      { faixa: "90+", centavos: 0 },
    ]);
  });

  it("quitado com menos do que apresentou = pago a menos (provável glosa)", () => {
    const [u] = summarizeConvenios([row({ recebidoCentavos: 85_000, quitadoEm: "2026-12-01" })], hoje).convenios;
    expect(u).toMatchObject({ pagoAMenosCentavos: 15_000, glosaInformadaCentavos: 0, atrasadoCentavos: 0, noPrazoCentavos: 0 });
    expect(u.perdaPct).toBe(15);
  });

  it("glosa informada não é contada de novo como pago a menos", () => {
    const [u] = summarizeConvenios([row({ recebidoCentavos: 85_000, quitadoEm: "2026-12-01", glosaInformadaCentavos: 10_000 })], hoje).convenios;
    expect(u).toMatchObject({ glosaInformadaCentavos: 10_000, pagoAMenosCentavos: 5_000 });
  });

  it("lote ainda não pago não entra em glosa nem em % de perda", () => {
    const [u] = summarizeConvenios([row()], hoje).convenios;
    expect(u).toMatchObject({ pagoAMenosCentavos: 0, glosaInformadaCentavos: 0, perdaPct: null });
  });

  it("agrupa por convênio, maior atraso primeiro", () => {
    const r = summarizeConvenios([row({ convenio: "Bradesco", vencimento: "2026-12-20" }), row(), row({ apresentadoCentavos: 50_000 })], hoje);
    expect(r.convenios.map((c) => [c.convenio, c.atrasadoCentavos])).toEqual([
      ["Unimed", 150_000],
      ["Bradesco", 0],
    ]);
    expect(r.totais.atrasadoCentavos).toBe(150_000);
  });

  it("perda do período conta pela data de quitação (quando ficou conhecida)", () => {
    const r = summarizeConvenios(
      [row({ recebidoCentavos: 90_000, quitadoEm: "2026-12-02" }), row({ recebidoCentavos: 70_000, quitadoEm: "2026-11-20" })],
      hoje,
      { from: "2026-12-01", to: "2026-12-31" },
    );
    expect(r.totais.perdaNoPeriodoCentavos).toBe(10_000);
  });

  it("sem nenhuma linha de convênio: vazio (a tela mostra ainda não medido)", () => {
    expect(summarizeConvenios([], hoje)).toEqual({
      convenios: [],
      totais: { apresentadoCentavos: 0, recebidoCentavos: 0, atrasadoCentavos: 0, perdaNoPeriodoCentavos: 0 },
    });
  });
});
