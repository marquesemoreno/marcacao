import { describe, it, expect } from "vitest";
import { CONTAS_DESDOBRADAS, DEFAULT_CHART, isInDre, parentCode, serveParaSaida, validateChart, type ChartAccount } from "./chart-of-accounts";
import { CODIGOS_SUGERIDOS } from "./account-suggest";

const byCode = new Map(DEFAULT_CHART.map((c) => [c.codigo, c]));

/** O plano como estava até 03/12/2026: código → grupo da DRE. FinMapeamentoConta e as contas
 * do banco guardam esses códigos, então nenhum pode sumir nem mudar de grupo. */
const PLANO_ANTERIOR: Record<string, string> = {
  "1": "RECEITA_BRUTA", "1.1": "RECEITA_BRUTA", "1.2": "RECEITA_BRUTA", "1.3": "RECEITA_BRUTA", "1.4": "RECEITA_BRUTA", "1.5": "RECEITA_BRUTA",
  "2": "DEDUCAO", "2.1": "DEDUCAO", "2.2": "DEDUCAO", "2.3": "DEDUCAO",
  "3": "CUSTO_DIRETO", "3.1": "CUSTO_DIRETO", "3.2": "CUSTO_DIRETO", "3.3": "CUSTO_DIRETO", "3.4": "CUSTO_DIRETO",
  "4": "DESPESA_ADMIN", "4.1": "DESPESA_PESSOAL", "4.2": "DESPESA_OCUPACAO", "4.3": "DESPESA_ADMIN", "4.4": "DESPESA_MARKETING",
  "5": "RESULTADO_FINANCEIRO", "6": "IMPOSTO_LUCRO",
  "7": "NAO_OPERACIONAL", "7.1": "NAO_OPERACIONAL", "7.2": "NAO_OPERACIONAL", "7.3": "NAO_OPERACIONAL", "7.4": "NAO_OPERACIONAL",
  "8": "TRANSFERENCIA",
};
const FOLHAS_ANTERIORES = Object.keys(PLANO_ANTERIOR).filter((c) => !["1", "2", "3", "4", "7"].includes(c));
/** Contas que a automação acha pelo papel do sistema: continuam folhas, com o mesmo código. */
const CONTAS_DO_SISTEMA = ["2.1", "3.3", "6", "7.3", "8"];

describe("plano de contas padrão de saúde", () => {
  it("é consistente: códigos únicos, pai existe, grupos e tipos de fluxo válidos, palavras-chave normalizadas", () => {
    expect(validateChart(DEFAULT_CHART)).toEqual([]);
  });

  it("é o plano ampliado (antes 28 contas) em até 3 níveis", () => {
    expect(DEFAULT_CHART.length).toBeGreaterThanOrEqual(70);
    expect(Math.max(...DEFAULT_CHART.map((c) => c.codigo.split(".").length))).toBe(3);
  });

  it("códigos estáveis: toda conta anterior continua existindo, no mesmo grupo da DRE", () => {
    for (const [codigo, grupo] of Object.entries(PLANO_ANTERIOR)) expect(byCode.get(codigo)?.grupoDre, codigo).toBe(grupo);
  });

  it("contas do sistema continuam folhas", () => {
    for (const codigo of CONTAS_DO_SISTEMA) expect(byCode.get(codigo)?.aceitaLancamento, codigo).toBe(true);
  });

  it("folha antiga que virou grupo tem para onde levar o que já estava nela: uma folha filha, do mesmo grupo da DRE", () => {
    const viraramGrupo = FOLHAS_ANTERIORES.filter((c) => !byCode.get(c)?.aceitaLancamento);
    expect(Object.keys(CONTAS_DESDOBRADAS).sort()).toEqual(viraramGrupo.sort());
    for (const [antiga, nova] of Object.entries(CONTAS_DESDOBRADAS)) {
      const destino = byCode.get(nova);
      expect(destino?.aceitaLancamento, nova).toBe(true);
      expect(parentCode(nova), nova).toBe(antiga);
      expect(destino?.grupoDre, nova).toBe(PLANO_ANTERIOR[antiga]);
      expect(destino?.nome, nova).toMatch(/^Outr/); // sem detalhe, não chuta uma conta específica
    }
  });

  it("toda sugestão automática de classificação aponta para uma folha", () => {
    for (const codigo of CODIGOS_SUGERIDOS) expect(byCode.get(codigo)?.aceitaLancamento, codigo).toBe(true);
  });

  it("tipo de fluxo: o que a DRE não separa (investimento × financiamento) e transferência", () => {
    expect(byCode.get("1.1")?.tipoFluxo).toBe("RECEITA");
    expect(byCode.get("3.1")?.tipoFluxo).toBe("VARIAVEL");
    expect(byCode.get("4.2.01")?.tipoFluxo).toBe("FIXO");
    expect(byCode.get("7.1")?.tipoFluxo).toBe("INVESTIMENTO");
    expect(byCode.get("7.2")?.tipoFluxo).toBe("FINANCIAMENTO");
    expect(byCode.get("7.3")?.tipoFluxo).toBe("FINANCIAMENTO");
    expect(byCode.get("8")?.tipoFluxo).toBe("MOVIMENTACAO");
    expect(byCode.get("4")?.tipoFluxo).toBeNull();
  });

  it("sugere como obrigatórias as contas fixas de todo mês", () => {
    const obrigatorias = DEFAULT_CHART.filter((c) => c.obrigatoria).map((c) => c.nome);
    expect(obrigatorias).toEqual(expect.arrayContaining(["Aluguel", "Energia elétrica", "Salários", "Contabilidade"]));
    expect(DEFAULT_CHART.filter((c) => c.obrigatoria && !c.aceitaLancamento)).toEqual([]);
  });
});

describe("validateChart", () => {
  const conta = (codigo: string, extra: Partial<ChartAccount> = {}): ChartAccount => ({
    codigo, nome: codigo, grupoDre: "RECEITA_BRUTA", aceitaLancamento: true, tipoFluxo: "RECEITA", palavrasChave: [], ...extra,
  });

  it("aponta código repetido, pai que não existe e conta de grupo aceitando lançamento", () => {
    const problems = validateChart([conta("1"), conta("1.1"), conta("1.1"), conta("9.1", { grupoDre: "DESPESA_ADMIN", tipoFluxo: "FIXO" })]);
    expect(problems).toEqual([
      "1.1: código repetido",
      "9.1: conta pai 9 não existe",
      "1: tem contas filhas, então não pode receber lançamento",
    ]);
  });

  it("aponta folha sem tipo de fluxo, tipo inválido, mais de 3 níveis e palavra-chave fora do padrão", () => {
    const problems = validateChart([
      conta("1", { aceitaLancamento: false, tipoFluxo: null }),
      conta("1.1", { tipoFluxo: null }),
      conta("1.2", { tipoFluxo: "OUTRO" as never }),
      conta("1.3", { aceitaLancamento: false, tipoFluxo: null }),
      conta("1.3.01", { aceitaLancamento: false, tipoFluxo: null }),
      conta("1.3.01.1", { palavrasChave: ["Convênio"] }),
    ]);
    expect(problems).toEqual([
      "1.1: folha sem tipo de fluxo",
      "1.2: tipo de fluxo OUTRO inválido",
      "1.3.01.1: mais de 3 níveis",
      '1.3.01.1: palavra-chave "Convênio" deve ser minúscula e sem acento',
    ]);
  });
});

describe("parentCode e isInDre", () => {
  it("o pai de 4.2.01 é 4.2; o de 4.2 é 4; conta raiz não tem pai", () => {
    expect(parentCode("4.2.01")).toBe("4.2");
    expect(parentCode("4.2")).toBe("4");
    expect(parentCode("4")).toBeNull();
  });

  it("transferências e não operacional ficam fora da DRE", () => {
    expect(isInDre("TRANSFERENCIA")).toBe(false);
    expect(isInDre("NAO_OPERACIONAL")).toBe(false);
    expect(isInDre("DEDUCAO")).toBe(true);
  });
});

describe("serveParaSaida", () => {
  it("receita e transferência não servem para lançar uma saída do banco", () => {
    expect(serveParaSaida("RECEITA_BRUTA")).toBe(false);
    expect(serveParaSaida("TRANSFERENCIA")).toBe(false);
  });
  it("despesas, custos, deduções, financeiro, impostos e não operacional servem", () => {
    for (const g of ["DEDUCAO", "CUSTO_DIRETO", "DESPESA_PESSOAL", "DESPESA_OCUPACAO", "DESPESA_ADMIN", "DESPESA_MARKETING", "RESULTADO_FINANCEIRO", "IMPOSTO_LUCRO", "NAO_OPERACIONAL"] as const)
      expect(serveParaSaida(g)).toBe(true);
  });
});
