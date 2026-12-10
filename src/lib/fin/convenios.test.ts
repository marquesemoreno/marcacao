import { describe, expect, it } from "vitest";
import { convenioDueDate, parseBridgeConvenios, summarizeBillingGaps, summarizeConvenios, type ConvenioReceivable } from "./convenios";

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

describe("parseBridgeConvenios", () => {
  const raw = {
    convenios: { "2": "UNIMED ", "3": "BRADESCO SAUDE" },
    lotes: [
      [10, "2", "2026-10-01", "2026-11-15", 1000.5, 0, 0, null],
      [11, "3", "2026-08-01", "2026-09-15", 500, 480, 20, "2026-10-20"],
      ["ruim"],
    ],
    guiasSemLote: [["2026-09-01", "2", 250.1, 117876], ["2026-13-01", "2", 1], ["2026-09-02", "3", 10]],
    chegouSemGuia: [["2026-11-02", "3", 5501]],
  };
  it("converte lotes, guias e chegadas, com o nome do convênio e centavos", () => {
    const r = parseBridgeConvenios(raw)!;
    expect(r.lotes).toEqual([
      row({ convenio: "UNIMED", emissao: "2026-10-01", vencimento: "2026-11-15", apresentadoCentavos: 100_050, glosaInformadaCentavos: 0 }),
      row({ convenio: "BRADESCO SAUDE", emissao: "2026-08-01", vencimento: "2026-09-15", apresentadoCentavos: 50_000, recebidoCentavos: 48_000, glosaInformadaCentavos: 2_000, quitadoEm: "2026-10-20" }),
    ]);
    expect(r.guiasSemLote).toEqual([
      { data: "2026-09-01", convenio: "UNIMED", centavos: 25_010, numero: 117876 },
      { data: "2026-09-02", convenio: "BRADESCO SAUDE", centavos: 1_000, numero: null },
    ]);
    expect(r.chegouSemGuia).toEqual([{ data: "2026-11-02", convenio: "BRADESCO SAUDE", numero: 5501 }]);
    expect(r.descartadas).toBe(2);
  });
  it("formato errado devolve null", () => {
    expect(parseBridgeConvenios({ lotes: "x" })).toBeNull();
    expect(parseBridgeConvenios(null)).toBeNull();
  });
});

describe("summarizeBillingGaps", () => {
  const g = (data: string, convenio = "UNIMED", centavos = 10_000) => ({ data, convenio, centavos });
  it("guia sem lote há mais de 45 dias é provável não enviada; até 45 aguarda o fechamento", () => {
    const r = summarizeBillingGaps([g("2026-10-25"), g("2026-10-24"), g("2026-06-01", "UNIMED", 5_000)], [], hoje);
    expect(r.convenios[0]).toMatchObject({
      convenio: "UNIMED",
      naoEnviadas: 2,
      naoEnviadasCentavos: 15_000,
      maisAntiga: "2026-06-01",
      aguardando: 1,
      aguardandoCentavos: 10_000,
      chegouSemGuia: 0,
    });
    expect(r.totais).toMatchObject({ naoEnviadas: 2, naoEnviadasCentavos: 15_000, chegouSemGuia: 0 });
  });
  it("chegou sem guia só conta depois da janela de 7 dias", () => {
    const r = summarizeBillingGaps([], [{ data: "2026-12-01", convenio: "CASSI" }, { data: "2026-12-02", convenio: "CASSI" }], hoje);
    expect(r.convenios).toEqual([expect.objectContaining({ convenio: "CASSI", chegouSemGuia: 1 })]);
    expect(r.totais.chegouSemGuia).toBe(1);
  });
  it("ordena pelo valor não enviado", () => {
    const r = summarizeBillingGaps([g("2026-01-01", "A", 1), g("2026-01-01", "B", 9)], [], hoje);
    expect(r.convenios.map((c) => c.convenio)).toEqual(["B", "A"]);
  });
});

describe("summarizeBillingGaps: lista para a faturista", () => {
  it("guarda as guias não enviadas e as chegadas sem guia de cada convênio, da mais antiga para a mais nova", () => {
    const r = summarizeBillingGaps(
      [
        { data: "2026-07-01", convenio: "UNIMED", centavos: 100, numero: 2 },
        { data: "2026-06-01", convenio: "UNIMED", centavos: 50, numero: 1 },
        { data: "2026-12-01", convenio: "UNIMED", centavos: 10, numero: 3 },
      ],
      [{ data: "2026-11-01", convenio: "UNIMED", numero: 9 }],
      hoje,
    );
    expect(r.convenios[0].guias).toEqual([
      { data: "2026-06-01", centavos: 50, numero: 1 },
      { data: "2026-07-01", centavos: 100, numero: 2 },
    ]);
    expect(r.convenios[0].chegadas).toEqual([{ data: "2026-11-01", numero: 9 }]);
  });
});
