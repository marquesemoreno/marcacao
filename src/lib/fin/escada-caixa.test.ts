import { describe, expect, it } from "vitest";
import { escadaCaixa, partesDoMovimento, type ParteCaixa } from "./escada-caixa";

const p = (id: string, grupo: ParteCaixa["grupo"], valorCentavos: number): ParteCaixa => ({ movimentoId: id, data: "2026-12-05", descricao: id, conta: grupo ?? "—", grupo, valorCentavos });

describe("partesDoMovimento", () => {
  it("baixa com rateio vira uma parte por linha, proporcional, e os centavos fecham", () => {
    const r = partesDoMovimento({ id: "m", data: "2026-12-05", descricao: "Energia", tipo: "BAIXA", valorCentavos: -1_001 }, [
      { conta: "4.2 Ocupação", grupo: "DESPESA_OCUPACAO", valorCentavos: 2 },
      { conta: "4.3 Admin", grupo: "DESPESA_ADMIN", valorCentavos: 1 },
    ]);
    expect(r.map((x) => [x.conta, x.valorCentavos])).toEqual([
      ["4.2 Ocupação", -667],
      ["4.3 Admin", -334],
    ]);
    expect(r.reduce((s, x) => s + x.valorCentavos, 0)).toBe(-1_001);
  });

  it("tarifa é resultado financeiro; transferência não entra; ajuste sem conta fica sem classificação", () => {
    expect(partesDoMovimento({ id: "t", data: "2026-12-05", descricao: "Tarifa", tipo: "TARIFA", valorCentavos: -1_290 }, [])[0].grupo).toBe("RESULTADO_FINANCEIRO");
    expect(partesDoMovimento({ id: "x", data: "2026-12-05", descricao: "TED", tipo: "TRANSFERENCIA", valorCentavos: -5_000 }, [])).toEqual([]);
    expect(partesDoMovimento({ id: "a", data: "2026-12-05", descricao: "PIX", tipo: "AJUSTE", valorCentavos: -3_000 }, [])[0].grupo).toBeNull();
  });
});

describe("escadaCaixa", () => {
  const partes = [
    p("rec", "RECEITA_BRUTA", 10_000_000),
    p("imp", "DEDUCAO", -600_000),
    p("rep", "CUSTO_DIRETO", -3_400_000),
    p("alu", "DESPESA_OCUPACAO", -1_000_000),
    p("fol", "DESPESA_PESSOAL", -3_000_000),
    p("tar", "RESULTADO_FINANCEIRO", -50_000),
    p("eqp", "NAO_OPERACIONAL", -500_000),
    p("pix", null, -30_000),
  ];

  it("recebimentos − variáveis = margem − fixos = operacional ± o resto = resultado de caixa", () => {
    const e = escadaCaixa(partes);
    expect(e.map((d) => [d.rotulo, d.centavos])).toEqual([
      ["Recebimentos", 10_000_000],
      ["(−) Gastos variáveis", -4_000_000],
      ["= Margem de contribuição", 6_000_000],
      ["(−) Gastos fixos", -4_000_000],
      ["= Saldo operacional", 2_000_000],
      ["(±) Financeiro e impostos", -50_000],
      ["(±) Não operacional", -500_000],
      ["(±) Sem classificação", -30_000],
      ["= Resultado de caixa do mês", 1_420_000],
    ]);
  });

  it("cada degrau que não é subtotal leva os lançamentos para abrir", () => {
    const e = escadaCaixa(partes);
    expect(e[1].itens.map((i) => i.movimentoId)).toEqual(["imp", "rep"]);
    expect(e[2].itens).toEqual([]);
  });

  it("degrau vazio de não operacional e sem classificação some", () => {
    const e = escadaCaixa([p("rec", "RECEITA_BRUTA", 100), p("alu", "DESPESA_OCUPACAO", -40)]);
    expect(e.map((d) => d.rotulo)).not.toContain("(±) Não operacional");
    expect(e.map((d) => d.rotulo)).not.toContain("(±) Sem classificação");
    expect(e.at(-1)!.centavos).toBe(60);
  });

  it("sem recebimento no Conecta, usa o recebido no sistema da clínica, marcado como externo", () => {
    const e = escadaCaixa([p("alu", "DESPESA_OCUPACAO", -40)], { recebidoExternoCentavos: 100 });
    expect(e[0]).toMatchObject({ rotulo: "Recebimentos", centavos: 100, externo: true });
    expect(e.at(-1)!.centavos).toBe(60);
  });
});
