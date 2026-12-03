import { describe, it, expect } from "vitest";
import { suggestChartCode } from "./account-suggest";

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
