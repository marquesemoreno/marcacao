import { describe, expect, it } from "vitest";
import { chaveRecorrencia, datasRecorrencia, lerChaveRecorrencia, MAX_REPETICOES, podeParar, resumirSeries } from "./recorrencia";

describe("datasRecorrencia", () => {
  it("repete todo mês até o mês escolhido, mantendo o dia", () => {
    const r = datasRecorrencia({ vencimento: "2026-12-10", emissao: "2026-12-01", competencia: "2026-12", ate: "2027-03" });
    expect(r).toEqual({
      ok: true,
      datas: [
        { numero: 1, vencimento: "2026-12-10", emissao: "2026-12-01", competencia: "2026-12" },
        { numero: 2, vencimento: "2027-01-10", emissao: "2027-01-01", competencia: "2027-01" },
        { numero: 3, vencimento: "2027-02-10", emissao: "2027-02-01", competencia: "2027-02" },
        { numero: 4, vencimento: "2027-03-10", emissao: "2027-03-01", competencia: "2027-03" },
      ],
    });
  });

  it("dia 31 vira o último dia do mês curto, sem arrastar para os seguintes", () => {
    const r = datasRecorrencia({ vencimento: "2027-01-31", emissao: "2027-01-31", competencia: "2027-01", ate: "2027-04" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.datas.map((d) => d.vencimento)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("competência anda junto, mesmo diferente do mês do vencimento", () => {
    // Aluguel de dezembro vence em 05/01.
    const r = datasRecorrencia({ vencimento: "2027-01-05", emissao: "2026-12-28", competencia: "2026-12", ate: "2027-03" });
    if (!r.ok) throw new Error(r.erro);
    expect(r.datas.map((d) => d.competencia)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(r.datas.map((d) => d.vencimento)).toEqual(["2027-01-05", "2027-02-05", "2027-03-05"]);
  });

  it("recusa 'até' antes do primeiro vencimento e passa do limite", () => {
    expect(datasRecorrencia({ vencimento: "2027-01-05", emissao: "2027-01-01", competencia: "2027-01", ate: "2026-12" })).toMatchObject({ ok: false });
    expect(datasRecorrencia({ vencimento: "2027-01-05", emissao: "2027-01-01", competencia: "2027-01", ate: "2027-01" })).toMatchObject({ ok: false });
    expect(datasRecorrencia({ vencimento: "2027-01-05", emissao: "2027-01-01", competencia: "2027-01", ate: "2031-01" })).toMatchObject({ ok: false });
    const limite = datasRecorrencia({ vencimento: "2027-01-05", emissao: "2027-01-01", competencia: "2027-01", ate: "2029-12" });
    expect(limite.ok && limite.datas.length).toBe(MAX_REPETICOES);
  });

  it("recusa formato errado", () => {
    expect(datasRecorrencia({ vencimento: "05/01/2027", emissao: "2027-01-01", competencia: "2027-01", ate: "2027-06" })).toMatchObject({ ok: false });
    expect(datasRecorrencia({ vencimento: "2027-01-05", emissao: "2027-01-01", competencia: "2027-01", ate: "jun" })).toMatchObject({ ok: false });
  });
});

describe("chave da série", () => {
  it("ida e volta", () => {
    expect(chaveRecorrencia("abc123", 4)).toBe("abc123#4");
    expect(lerChaveRecorrencia("abc123#4")).toEqual({ serieId: "abc123", numero: 4 });
    expect(lerChaveRecorrencia("abc123")).toBeNull();
    expect(lerChaveRecorrencia(null)).toBeNull();
  });
});

describe("podeParar", () => {
  it("só o que ainda não foi pago nem cancelado", () => {
    expect(podeParar("RASCUNHO")).toBe(true);
    expect(podeParar("AGUARDANDO_APROVACAO")).toBe(true);
    expect(podeParar("APROVADO")).toBe(true);
    expect(podeParar("AGENDADO")).toBe(true);
    expect(podeParar("PAGO")).toBe(false);
    expect(podeParar("CONCILIADO")).toBe(false);
    expect(podeParar("CANCELADO")).toBe(false);
  });
});

describe("resumirSeries", () => {
  const base = { descricao: "Aluguel", valorCentavos: 500_000, contraparte: "Imobiliária", temBaixa: false };
  const titulos = [
    { ...base, id: "s1", origem: "CONECTA", origemId: null, vencimento: "2026-11-05", etapa: "PAGO" },
    { ...base, id: "t2", origem: "RECORRENCIA", origemId: "s1#2", vencimento: "2026-12-05", etapa: "APROVADO" },
    { ...base, id: "t3", origem: "RECORRENCIA", origemId: "s1#3", vencimento: "2027-01-05", etapa: "RASCUNHO" },
    { ...base, id: "t4", origem: "RECORRENCIA", origemId: "s1#4", vencimento: "2027-02-05", etapa: "CANCELADO" },
    // Conta comum, sem série.
    { ...base, id: "x", origem: "CONECTA", origemId: null, vencimento: "2026-12-01", etapa: "RASCUNHO" },
  ];

  it("agrupa pela primeira conta e conta o que falta", () => {
    expect(resumirSeries(titulos, "2026-12-02")).toEqual([
      {
        serieId: "s1",
        descricao: "Aluguel",
        contraparte: "Imobiliária",
        valorCentavos: 500_000,
        total: 3,
        pagas: 1,
        primeiroVencimento: "2026-11-05",
        ultimoVencimento: "2027-01-05",
        proximoVencimento: "2026-12-05",
        paraParar: ["t2", "t3"],
      },
    ]);
  });

  it("parar não pega a conta já vencida nem a com pagamento parcial", () => {
    const r = resumirSeries(titulos, "2026-12-10");
    expect(r[0].paraParar).toEqual(["t3"]);
    const comBaixa = titulos.map((t) => (t.id === "t3" ? { ...t, temBaixa: true } : t));
    expect(resumirSeries(comBaixa, "2026-12-02")[0].paraParar).toEqual(["t2"]);
  });

  it("série cuja primeira conta saiu da lista (cancelada/antiga) ainda aparece", () => {
    const r = resumirSeries(titulos.filter((t) => t.id !== "s1"), "2026-12-02");
    expect(r[0]).toMatchObject({ serieId: "s1", total: 2, pagas: 0 });
  });

  it("série toda encerrada some", () => {
    const encerrada = titulos.map((t) => (t.id === "t2" || t.id === "t3" ? { ...t, etapa: "CANCELADO" } : t));
    expect(resumirSeries(encerrada, "2026-12-02")).toEqual([]);
  });
});
