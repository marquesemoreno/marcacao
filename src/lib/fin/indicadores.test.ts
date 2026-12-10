import { describe, expect, it } from "vitest";
import { indicadoresDoMes } from "./indicadores";

const secao = (codigo: string, linhas: [string, number][]) => ({
  codigo,
  nome: codigo,
  centavos: linhas.reduce((s, [, c]) => s + c, 0),
  linhas: linhas.map(([c, centavos]) => ({ codigo: c, nome: c, centavos })),
});

const mes = [
  secao("1", [["1.1", 100_000]]),
  secao("2", [["2.1", -5_000]]),
  secao("3", [["3.1", -30_000], ["3.2", -10_000]]),
  secao("4", [["4.1.01", -15_000], ["4.1.06", -8_000], ["4.10", -2_000], ["4.2", -5_000]]),
  secao("5", [["5.1", -1_000]]),
  secao("6", [["6.1", -3_000]]),
];

describe("indicadoresDoMes", () => {
  it("calcula lucro do dono, custo com gente, custo direto e margem EBITDA", () => {
    const i = indicadoresDoMes(mes);
    // resultado = 100 - 5 - 40 - 30 - 1 - 3 = 21 mil; + pró-labore 8 mil
    expect(i.lucroDonoCentavos).toBe(29_000);
    // gente = 3.1 (30) + 4.1.* (15 + 8) = 53 mil; "4.10" não é 4.1
    expect(i.custoGenteBp).toBe(5_300);
    expect(i.custoDiretoBp).toBe(4_000);
    // EBITDA = 100 - 5 - 40 - 30 = 25 mil
    expect(i.margemEbitdaBp).toBe(2_500);
  });

  it("receita zero deixa as porcentagens vazias", () => {
    const i = indicadoresDoMes([secao("4", [["4.1.06", -1_000]])]);
    expect(i.custoGenteBp).toBeNull();
    expect(i.custoDiretoBp).toBeNull();
    expect(i.margemEbitdaBp).toBeNull();
    expect(i.lucroDonoCentavos).toBe(0);
  });
});
