import { describe, it, expect } from "vitest";
import { buildDre, type SourceLine } from "./dre";
import { compareDre, comparePeriodo, monthsEnding, variacao } from "./dre-compare";

const mapa = { rp: "1.1", rc: "1.2", iss: "2.1", sal: "4.1.01", alu: "4.2.01", tar: "5.2" };
const mes = (linhas: [string, "R" | "P", number][]) =>
  buildDre(
    linhas.map(([contaId, tipo, centavos]): SourceLine => ({ contaId, contaNome: contaId, tipo, centavos })),
    mapa,
  );

describe("monthsEnding", () => {
  it("devolve N meses em ordem crescente terminando no mês pedido, virando o ano", () => {
    expect(monthsEnding("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsEnding("2026-11", 1)).toEqual(["2026-11"]);
  });
});

describe("comparePeriodo", () => {
  it("ano: o mesmo mês do ano anterior e o mês, nessa ordem (a variação é contra o ano anterior)", () => {
    expect(comparePeriodo("2026-02", "ano")).toEqual({ modo: "ano", meses: ["2025-02", "2026-02"] });
  });
  it("número de meses aceito vira meses seguidos; valor estranho cai em 6", () => {
    expect(comparePeriodo("2026-02", "3")).toEqual({ modo: "seguidos", meses: monthsEnding("2026-02", 3) });
    expect(comparePeriodo("2026-02", "12").meses).toHaveLength(12);
    expect(comparePeriodo("2026-02", "7").meses).toHaveLength(6);
    expect(comparePeriodo("2026-02", undefined).meses).toHaveLength(6);
  });
});

describe("variacao", () => {
  it("é a mudança em relação ao mês anterior, sobre o valor absoluto do anterior", () => {
    expect(variacao(120, 100)).toBeCloseTo(0.2);
    expect(variacao(80, 100)).toBeCloseTo(-0.2);
    // despesa (negativa) que cresce: -150 contra -100 é 50% a mais de despesa → piora
    expect(variacao(-150, -100)).toBeCloseTo(-0.5);
  });
  it("sem base no mês anterior não há variação", () => {
    expect(variacao(100, 0)).toBeNull();
    expect(variacao(0, 0)).toBeNull();
  });
});

describe("compareDre", () => {
  const set = mes([
    ["rp", "R", 100_00],
    ["iss", "P", 5_00],
    ["sal", "P", 40_00],
  ]);
  const out = mes([
    ["rp", "R", 80_00],
    ["rc", "R", 40_00],
    ["iss", "P", 6_00],
    ["sal", "P", 40_00],
    ["alu", "P", 10_00],
  ]);
  const cmp = compareDre([
    { month: "2026-09", dre: set },
    { month: "2026-10", dre: out },
  ]);
  const row = (key: string) => cmp.linhas.find((l) => l.key === key)!;

  it("monta as linhas na ordem da DRE, com seções, contas e subtotais", () => {
    expect(cmp.meses).toEqual(["2026-09", "2026-10"]);
    const keys = cmp.linhas.map((l) => l.key);
    expect(keys.indexOf("s:1")).toBeLessThan(keys.indexOf("l:1.1"));
    expect(keys.indexOf("t:receitaLiquida")).toBeGreaterThan(keys.indexOf("s:2"));
    expect(keys.indexOf("t:ebitda")).toBeGreaterThan(keys.indexOf("s:4"));
    expect(keys[keys.length - 1]).toBe("t:resultadoLiquido");
  });

  it("traz o valor de cada mês, o total do período e a variação do último mês", () => {
    expect(row("s:1").valores).toEqual([100_00, 120_00]);
    expect(row("s:1").total).toBe(220_00);
    expect(row("s:1").variacao).toBeCloseTo(0.2);
    expect(row("t:resultadoLiquido").valores).toEqual([55_00, 64_00]);
  });

  it("traz o peso de cada linha na receita bruta do mês (análise vertical)", () => {
    expect(row("s:4").pesos[0]).toBeCloseTo(-0.4);
    expect(row("s:4").pesos[1]).toBeCloseTo(-50 / 120);
  });

  it("mostra conta que teve valor em algum mês e esconde conta zerada no período todo", () => {
    expect(row("l:1.2").valores).toEqual([0, 40_00]);
    expect(row("l:4.2.01").variacao).toBeNull();
    expect(cmp.linhas.find((l) => l.key === "l:1.3")).toBeUndefined();
  });

  it("não repete a conta quando ela é a única com valor na seção", () => {
    // seção 2 só tem 2.1 com valor: a linha da seção já diz tudo
    expect(cmp.linhas.find((l) => l.key === "l:2.1")).toBeUndefined();
  });

  it("sem receita no mês, o peso fica vazio", () => {
    const vazio = compareDre([{ month: "2026-11", dre: mes([["sal", "P", 10_00]]) }]);
    expect(vazio.linhas.find((l) => l.key === "s:4")!.pesos).toEqual([null]);
  });
});
