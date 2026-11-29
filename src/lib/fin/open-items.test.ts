import { describe, it, expect } from "vitest";
import { parseBridgeOpenItems } from "./open-items";

describe("parseBridgeOpenItems", () => {
  it("converte as linhas da ponte [vencimento, tipo, saldo em reais, títulos] para centavos", () => {
    expect(parseBridgeOpenItems([["2026-12-01", "R", 1234.565, 2], ["2026-12-02", "P", 0.1 + 0.2, 1]]).itens).toEqual([
      { vencimento: "2026-12-01", tipo: "R", saldoCentavos: 123457, titulos: 2 },
      { vencimento: "2026-12-02", tipo: "P", saldoCentavos: 30, titulos: 1 },
    ]);
  });

  it("descarta linha quebrada em vez de somar lixo, e conta quantas foram descartadas", () => {
    const linhas = [["2026-12-01", "R", 10, 1], ["01/12/2026", "R", 10, 1], ["2026-12-01", "X", 10, 1], ["2026-12-01", "P", "dez", 1], null];
    const { itens, descartadas } = parseBridgeOpenItems(linhas);
    expect(itens).toHaveLength(1);
    expect(descartadas).toBe(4);
  });
});
