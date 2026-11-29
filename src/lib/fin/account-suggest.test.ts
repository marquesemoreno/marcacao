import { describe, it, expect } from "vitest";
import { suggestChartCode } from "./account-suggest";

describe("suggestChartCode", () => {
  it("sugere a conta do plano padrão pelos nomes reais do plano da Santa Clara", () => {
    const casos: [string, "R" | "P", string][] = [
      ["Convênio Particular", "R", "1.1"],
      ["Convênio SUS", "R", "1.2"],
      ["CONVENIO PLANSERV", "R", "1.2"],
      ["Convênio Bradesco", "R", "1.2"],
      ["Salários", "P", "4.1"],
      ["Previdência", "P", "4.1"],
      ["Honorários Médicos Particular", "P", "3.1"],
      ["Honorários médicos convênio", "P", "3.1"],
      ["Material/medicamento", "P", "3.2"],
      ["OPME", "P", "3.2"],
      ["IRPJ", "P", "6"],
      ["ISS", "P", "2.1"],
      ["Aluguel", "P", "4.2"],
      ["Energia elétrica", "P", "4.2"],
      ["Tarifas bancárias", "P", "5"],
      ["Honorários contábeis", "P", "4.3"],
      ["Publicidade", "P", "4.4"],
      ["Transferência entre contas", "P", "8"],
      // Nomes reais da ponte da Santa Clara (29/11/2026)
      ["Medicamento e material Hospitalar", "P", "3.2"],
      ["Honorários Médicos - Particular", "P", "3.1"],
      ["Gases medicinais", "P", "3.2"],
      ["Oxigênio", "P", "3.2"],
      ["Material de limpeza", "P", "4.2"],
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
