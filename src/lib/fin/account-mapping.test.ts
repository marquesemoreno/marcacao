import { describe, it, expect } from "vitest";
import { accountsToClassify, validateMappingCode } from "./account-mapping";
import type { SourceLine } from "./dre";

const l = (contaId: string, contaNome: string, tipo: "R" | "P", centavos: number): SourceLine => ({ contaId, contaNome, tipo, centavos });

describe("accountsToClassify", () => {
  it("uma linha por conta, com o que está salvo, a sugestão e o maior valor primeiro", () => {
    const contas = accountsToClassify(
      [l("1", "Salários", "P", 500), l("2", "Convênio SUS", "R", 900), l("3", "Diversos", "P", 50)],
      { "1": "4.3" },
    );
    expect(contas).toEqual([
      { contaId: "2", contaNome: "Convênio SUS", tipo: "R", centavos: 900, salvo: null, sugestao: "1.2" },
      { contaId: "1", contaNome: "Salários", tipo: "P", centavos: 500, salvo: "4.3", sugestao: "4.1.01" },
      { contaId: "3", contaNome: "Diversos", tipo: "P", centavos: 50, salvo: null, sugestao: null },
    ]);
  });

  it("conta com receita e despesa no mesmo período: soma tudo e o tipo é o de maior valor", () => {
    const [conta] = accountsToClassify([l("5", "Juros", "R", 100), l("5", "Juros", "P", 300)], {});
    expect(conta).toMatchObject({ contaId: "5", tipo: "P", centavos: 400 });
  });
});

describe("validateMappingCode", () => {
  it("só aceita conta folha do plano padrão (5 virou grupo em 03/12)", () => {
    expect(validateMappingCode("3.1")).toBe(true);
    expect(validateMappingCode("5.2")).toBe(true);
    expect(validateMappingCode("5")).toBe(false);
    expect(validateMappingCode("3")).toBe(false);
    expect(validateMappingCode("9.9")).toBe(false);
  });
});
