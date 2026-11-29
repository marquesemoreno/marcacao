import { describe, it, expect } from "vitest";
import { formatBRL, splitInstallments, toCentavos } from "./money";

describe("formatBRL", () => {
  it("mostra centavos como reais, com milhar e negativo", () => {
    expect(formatBRL(123456)).toBe("R$ 1.234,56");
    expect(formatBRL(5)).toBe("R$ 0,05");
    expect(formatBRL(-1990)).toBe("-R$ 19,90");
    expect(formatBRL(100000000)).toBe("R$ 1.000.000,00");
  });
});

describe("splitInstallments", () => {
  it("divide em parcelas iguais e a sobra de centavos vai na última", () => {
    expect(splitInstallments(10000, 3)).toEqual([3333, 3333, 3334]);
    expect(splitInstallments(100, 1)).toEqual([100]);
    expect(splitInstallments(30000, 3)).toEqual([10000, 10000, 10000]);
  });

  it("recusa número de parcelas ou valor impossível", () => {
    expect(() => splitInstallments(10000, 0)).toThrow();
    expect(() => splitInstallments(10000, 1.5)).toThrow();
    expect(() => splitInstallments(2, 3)).toThrow(/parcela/i);
    expect(() => splitInstallments(10.5, 2)).toThrow();
  });
});

describe("toCentavos", () => {
  it("lê valor digitado no formato brasileiro", () => {
    expect(toCentavos("1.234,56")).toBe(123456);
  });

  it("aceita R$, espaços, inteiro e uma casa decimal", () => {
    expect(toCentavos(" R$ 250 ")).toBe(25000);
    expect(toCentavos("0,5")).toBe(50);
    expect(toCentavos("19,90")).toBe(1990);
  });

  it("recusa o que não é valor em reais, em vez de adivinhar", () => {
    for (const bad of ["", "abc", "1,234", "12,3,4", "1.2.3,00x", "--5"]) {
      expect(() => toCentavos(bad), bad).toThrow(/valor inválido/i);
    }
  });
});
