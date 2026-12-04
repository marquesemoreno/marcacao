import { describe, it, expect } from "vitest";
import { suggestChartCode } from "./account-suggest";
import { DEFAULT_CHART } from "./chart-of-accounts";

describe("suggestChartCode", () => {
  it("sugere a conta do plano padrão pelos nomes reais do plano da Santa Clara", () => {
    const casos: [string, "R" | "P", string][] = [
      ["Convênio Particular", "R", "1.1"],
      ["Convênio SUS", "R", "1.2"],
      ["CONVENIO PLANSERV", "R", "1.2"],
      ["Convênio Bradesco", "R", "1.2"],
      ["Salários", "P", "4.1.01"],
      ["Previdência", "P", "4.1.02"],
      ["Honorários Médicos Particular", "P", "3.1"],
      ["Honorários médicos convênio", "P", "3.1"],
      ["Material/medicamento", "P", "3.2.05"],
      ["OPME", "P", "3.2.03"],
      ["IRPJ", "P", "6"],
      ["ISS", "P", "2.1"],
      ["Aluguel", "P", "4.2.01"],
      ["Energia elétrica", "P", "4.2.04"],
      ["Tarifas bancárias", "P", "5.2"],
      ["Honorários contábeis", "P", "4.3.01"],
      ["Publicidade", "P", "4.4.01"],
      ["Transferência entre contas", "P", "8"],
      // Nomes reais da ponte da Santa Clara (29/11/2026)
      ["Medicamento e material Hospitalar", "P", "3.2.05"],
      ["Honorários Médicos - Particular", "P", "3.1"],
      ["Gases medicinais", "P", "3.2.04"],
      ["Oxigênio", "P", "3.2.04"],
      ["Material de limpeza", "P", "4.2.07"],
      // Plano ampliado (03/12/2026): a sugestão cai na conta detalhada
      ["Material de escritório", "P", "4.3.05"],
      ["Medicamentos", "P", "3.2.02"],
      ["FGTS", "P", "4.1.02"],
      ["Pró-labore", "P", "4.1.06"],
      ["Férias", "P", "4.1.04"],
      ["Condomínio", "P", "4.2.02"],
      ["Água", "P", "4.2.05"],
      ["Internet", "P", "4.3.04"],
      ["Juros", "P", "5.1"],
      ["IOF", "P", "5.4"],
      ["Rendimento de aplicação", "R", "5.5"],
    ];
    for (const [nome, tipo, esperado] of casos) expect(suggestChartCode(nome, tipo), nome).toBe(esperado);
  });

  it("não chuta quando não reconhece o nome", () => {
    expect(suggestChartCode("Diversos", "P")).toBeNull();
    expect(suggestChartCode("Outros", "R")).toBeNull();
  });

  it("receita de convênio não vira despesa, e despesa com 'convênio' no nome não vira receita", () => {
    expect(suggestChartCode("Convênio SUS", "P")).toBeNull();
    expect(suggestChartCode("Salários", "R")).toBeNull();
  });
});

describe("suggestChartCode com o plano da empresa (palavras-chave)", () => {
  type Conta = (typeof DEFAULT_CHART)[number] & { ativo?: boolean };
  const plano = (mudar: (c: Conta[]) => Conta[] = (c) => c): Conta[] => mudar(DEFAULT_CHART.map((c) => ({ ...c, palavrasChave: [...c.palavrasChave] })));
  const nova = (codigo: string, grupoDre: Conta["grupoDre"], palavrasChave: string[], extra: Partial<Conta> = {}): Conta => ({
    codigo,
    nome: `Conta ${codigo}`,
    grupoDre,
    aceitaLancamento: true,
    tipoFluxo: "FIXO",
    palavrasChave,
    ...extra,
  });

  it("palavra que a empresa acrescentou vale antes das regras fixas", () => {
    const p = plano((c) => [...c, nova("4.2.10", "DESPESA_OCUPACAO", ["aluguel sala 2"])]);
    expect(suggestChartCode("Aluguel sala 2 - dezembro", "P", p)).toBe("4.2.10");
    expect(suggestChartCode("Aluguel", "P", p)).toBe("4.2.01");
  });

  it("palavra da empresa em conta do modelo também vale (ex.: nome da concessionária)", () => {
    const p = plano((c) => c.map((x) => (x.codigo === "4.2.05" ? { ...x, palavrasChave: [...x.palavrasChave, "embasa"] } : x)));
    expect(suggestChartCode("EMBASA/fatura 12-2026", "P", p)).toBe("4.2.05");
    expect(suggestChartCode("EMBASA fatura 12/2026", "P")).toBeNull();
  });

  it("casa palavra inteira (aceita plural), não pedaço de palavra", () => {
    const p = plano((c) => [...c, nova("4.3.11", "DESPESA_ADMIN", ["luz"])]);
    expect(suggestChartCode("Luzia Ferreira", "P", p)).toBeNull();
    expect(suggestChartCode("Uniformes da recepção", "P", p)).toBe("4.1.07");
  });

  it("palavras do modelo entram quando as regras fixas não reconhecem", () => {
    expect(suggestChartCode("Maquininha Stone", "P")).toBe("3.3");
    expect(suggestChartCode("PCMSO anual", "P")).toBe("4.1.08");
  });

  it("conta desativada ou fora do plano não é sugerida, nem pela regra fixa", () => {
    const sem = plano((c) => c.map((x) => (x.codigo === "4.2.01" ? { ...x, ativo: false } : x)));
    expect(suggestChartCode("Aluguel", "P", sem)).toBeNull();
    const semConta = plano((c) => c.filter((x) => x.codigo !== "4.2.04"));
    expect(suggestChartCode("Energia elétrica", "P", semConta)).toBeNull();
  });

  it("respeita entrada × saída: palavra de despesa não vira receita e vice-versa", () => {
    const p = plano((c) => [...c, nova("4.2.10", "DESPESA_OCUPACAO", ["coworking"]), nova("1.8", "RECEITA_BRUTA", ["sublocacao"], { tipoFluxo: "RECEITA" })]);
    expect(suggestChartCode("Coworking", "R", p)).toBeNull();
    expect(suggestChartCode("Sublocação", "P", p)).toBeNull();
    expect(suggestChartCode("Sublocação", "R", p)).toBe("1.8");
  });

  it("a palavra mais longa decide; empate entre contas diferentes não sugere por palavra", () => {
    // O empate é entre conta nova e conta do modelo: nenhuma das duas pode ganhar depois, na rodada das palavras do modelo.
    const comSala = (c: Conta[]) => c.map((x) => (x.codigo === "4.3.05" ? { ...x, palavrasChave: [...x.palavrasChave, "sala"] } : x));
    const p = plano((c) => [...comSala(c), nova("4.2.10", "DESPESA_OCUPACAO", ["sala"]), nova("4.2.11", "DESPESA_OCUPACAO", ["sala 2"])]);
    expect(suggestChartCode("Sala 2", "P", p)).toBe("4.2.11");
    expect(suggestChartCode("Sala 1", "P", p)).toBeNull();
  });
});
