import { describe, expect, it } from "vitest";
import { atrasadas, faltantesDoMes, linhasArbitradas, situacaoDoMes, sugerirMedia, vencimentoNoMes, type Obrigatoria } from "./obrigatorias";

const o = (p: Partial<Obrigatoria> & { id: string; nome: string }): Obrigatoria => ({ contaId: "c-ocup", contraparteId: null, valorMedioCentavos: 100_000, diaVencimento: 10, ...p });

describe("faltantesDoMes", () => {
  const aluguel = o({ id: "a", nome: "Aluguel", contraparteId: "imob" });
  const luz = o({ id: "l", nome: "Energia" });
  const agua = o({ id: "w", nome: "Água" });

  it("com fornecedor: conta + fornecedor batem, a descrição não importa", () => {
    const r = faltantesDoMes([aluguel], [{ contaId: "c-ocup", contraparteId: "imob", descricao: "Sala 2 - dezembro" }]);
    expect(r).toEqual([]);
  });

  it("com fornecedor: outro fornecedor na mesma conta não conta", () => {
    const r = faltantesDoMes([aluguel], [{ contaId: "c-ocup", contraparteId: "outro", descricao: "Aluguel" }]);
    expect(r.map((x) => x.id)).toEqual(["a"]);
  });

  it("sem fornecedor: acha pelo nome na descrição, sem acento e sem caixa", () => {
    const r = faltantesDoMes([luz, agua], [{ contaId: "c-ocup", contraparteId: null, descricao: "ENERGIA - Coelba dez" }, { contaId: "c-ocup", contraparteId: null, descricao: "agua embasa" }]);
    expect(r).toEqual([]);
  });

  it("nome na descrição mas em outra conta do plano não conta", () => {
    const r = faltantesDoMes([luz], [{ contaId: "c-admin", contraparteId: null, descricao: "Energia" }]);
    expect(r.map((x) => x.id)).toEqual(["l"]);
  });

  it("nada lançado: todas faltam", () => {
    expect(faltantesDoMes([aluguel, luz], []).map((x) => x.id)).toEqual(["a", "l"]);
  });
});

describe("situacaoDoMes", () => {
  const luz = o({ id: "l", nome: "Energia" });
  const agua = o({ id: "w", nome: "Água" });
  const net = o({ id: "n", nome: "Internet" });

  it("rascunho ou aguardando aprovação não está no resultado da DRE: fica 'em aprovação', não lançada", () => {
    const r = situacaoDoMes(
      [luz, agua, net],
      [
        { contaId: "c-ocup", contraparteId: null, descricao: "Energia dez", previsto: false },
        { contaId: "c-ocup", contraparteId: null, descricao: "Água dez", previsto: true },
      ],
    );
    expect(r.faltantes.map((x) => x.id)).toEqual(["n"]);
    expect(r.emAprovacao.map((x) => x.id)).toEqual(["w"]);
  });

  it("uma aprovada basta, mesmo com outra em rascunho", () => {
    const r = situacaoDoMes([luz], [
      { contaId: "c-ocup", contraparteId: null, descricao: "Energia (rascunho)", previsto: true },
      { contaId: "c-ocup", contraparteId: null, descricao: "Energia", previsto: false },
    ]);
    expect(r).toEqual({ faltantes: [], emAprovacao: [] });
  });
});

describe("vencimentoNoMes", () => {
  it("dia que não existe no mês vira o último dia", () => {
    expect(vencimentoNoMes("2027-02", 31)).toBe("2027-02-28");
    expect(vencimentoNoMes("2026-12", 5)).toBe("2026-12-05");
  });
  it("sem dia: dia 10", () => {
    expect(vencimentoNoMes("2026-12", null)).toBe("2026-12-10");
  });
});

describe("atrasadas", () => {
  const f = [o({ id: "a", nome: "Aluguel", diaVencimento: 5 }), o({ id: "b", nome: "Internet", diaVencimento: 20 })];
  it("no mês corrente, só as que já passaram do dia de vencimento", () => {
    expect(atrasadas(f, "2026-12", "2026-12-10").map((x) => x.id)).toEqual(["a"]);
  });
  it("mês passado: todas; mês futuro: nenhuma", () => {
    expect(atrasadas(f, "2026-11", "2026-12-10").map((x) => x.id)).toEqual(["a", "b"]);
    expect(atrasadas(f, "2027-01", "2026-12-10")).toEqual([]);
  });
});

describe("linhasArbitradas", () => {
  it("vira despesa (P) na conta do plano, com chave própria e o total", () => {
    const r = linhasArbitradas([o({ id: "a", nome: "Aluguel", contaId: "c-ocup", valorMedioCentavos: 300_000 }), o({ id: "x", nome: "Sem conta", contaId: "sumiu" })], { "c-ocup": "4.2" });
    expect(r.linhas).toEqual([{ contaId: "arb:a", contaNome: "Aluguel (arbitrado)", tipo: "P", centavos: 300_000 }]);
    expect(r.mapa).toEqual({ "arb:a": "4.2" });
    expect(r.totalCentavos).toBe(300_000);
  });
});

describe("sugerirMedia", () => {
  it("média dos últimos 3 meses com valor, arredondada", () => {
    expect(sugerirMedia([50_000, 0, 100_000, 110_000, 120_001])).toBe(110_000);
  });
  it("sem histórico: null", () => {
    expect(sugerirMedia([0, 0])).toBeNull();
    expect(sugerirMedia([])).toBeNull();
  });
});
