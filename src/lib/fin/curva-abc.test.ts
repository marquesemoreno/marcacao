import { describe, it, expect } from "vitest";
import { curvaAbc, gastosDaDre } from "./curva-abc";

const item = (chave: string, centavos: number) => ({ chave, nome: chave, centavos });

describe("curvaAbc", () => {
  it("ordena do maior para o menor, com % e % acumulado; A até 80%, B até 95%, C o resto", () => {
    const r = curvaAbc([item("luz", 500), item("aluguel", 7_000), item("material", 1_500), item("café", 1_000)]);
    expect(r.totalCentavos).toBe(10_000);
    expect(r.itens.map((i) => [i.chave, i.pct, i.acumulado, i.classe])).toEqual([
      ["aluguel", 70, 70, "A"],
      // Entra na A quem começa antes de 80%: a conta que cruza a linha é das grandes.
      ["material", 15, 85, "A"],
      ["café", 10, 95, "B"],
      ["luz", 5, 100, "C"],
    ]);
    expect(r.classes).toEqual({ A: { itens: 2, centavos: 8_500 }, B: { itens: 1, centavos: 1_000 }, C: { itens: 1, centavos: 500 } });
  });

  it("junta a mesma chave e deixa de fora valor zero ou negativo (estorno)", () => {
    const r = curvaAbc([item("x", 300), item("x", 200), item("y", 0), item("z", -50)]);
    expect(r.itens.map((i) => [i.chave, i.centavos])).toEqual([["x", 500]]);
  });

  it("empate desempata pelo nome, para a ordem não mudar entre recargas", () => {
    expect(curvaAbc([item("b", 100), item("a", 100)]).itens.map((i) => i.chave)).toEqual(["a", "b"]);
  });

  it("sem gasto = sem dado", () => {
    expect(curvaAbc([])).toEqual({ totalCentavos: 0, itens: [], classes: { A: { itens: 0, centavos: 0 }, B: { itens: 0, centavos: 0 }, C: { itens: 0, centavos: 0 } } });
  });
});

describe("gastosDaDre", () => {
  it("pega as contas de gasto (seções 2 a 6, valor negativo) e ignora receita e receita financeira", () => {
    const secoes = [
      { codigo: "1", nome: "Receita", centavos: 9_000, linhas: [{ codigo: "1.1", nome: "Consultas", centavos: 9_000 }] },
      { codigo: "4", nome: "Fixas", centavos: -3_000, linhas: [{ codigo: "4.1", nome: "Aluguel", centavos: -3_000 }] },
      { codigo: "5", nome: "Financeiro", centavos: 100, linhas: [{ codigo: "5.6", nome: "Rendimento", centavos: 300 }, { codigo: "5.1", nome: "Juros", centavos: -200 }] },
    ];
    expect(gastosDaDre(secoes)).toEqual([
      { chave: "4.1", nome: "4.1 Aluguel", centavos: 3_000 },
      { chave: "5.1", nome: "5.1 Juros", centavos: 200 },
    ]);
  });
});
