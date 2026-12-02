import { describe, expect, it } from "vitest";
import { parecerDoMes, type EntradaParecer } from "./parecer";

const sec = (codigo: string, centavos: number, linhas: [string, string, number][] = []) => ({ codigo, nome: codigo, centavos, linhas: linhas.map(([c, nome, v]) => ({ codigo: c, nome, centavos: v })) });
const mes = (receita: number, custos: number, ocupacao: number, pessoal: number) => [
  sec("1", receita, [["1.1", "Consultas particulares", receita]]),
  sec("2", 0),
  sec("3", custos, [["3.1", "Repasse médico", custos]]),
  sec("4", ocupacao + pessoal, [
    ["4.1", "Pessoal", pessoal],
    ["4.2", "Ocupação", ocupacao],
  ]),
  sec("5", 0),
  sec("6", 0),
];

const base: EntradaParecer = {
  atual: mes(10_000_000, -4_000_000, -1_000_000, -3_000_000), // resultado 2 mi
  anterior: { rotulo: "novembro", secoes: mes(8_000_000, -3_200_000, -600_000, -3_000_000) },
  mesAberto: false,
  faltantes: 0,
  metaReceita: null,
  pontoEquilibrio: null,
};

describe("parecerDoMes", () => {
  it("resultado, receita × mês anterior e o gasto que mais subiu", () => {
    const p = parecerDoMes(base);
    expect(p[0]).toBe("O mês fechou com lucro de R$ 20.000,00, 20% da receita.");
    expect(p[1]).toBe("A receita subiu 25% sobre novembro (R$ 80.000,00 → R$ 100.000,00).");
    expect(p).toContain("O gasto que mais cresceu foi Repasse médico: R$ 8.000,00 a mais que em novembro.");
  });

  it("prejuízo e mês aberto mudam o texto", () => {
    const p = parecerDoMes({ ...base, atual: mes(5_000_000, -4_000_000, -1_000_000, -3_000_000), mesAberto: true });
    expect(p[0]).toBe("Até agora o mês tem prejuízo de R$ 30.000,00.");
  });

  it("mês aberto não se compara com o mês anterior inteiro (seria injusto)", () => {
    const p = parecerDoMes({ ...base, mesAberto: true });
    expect(p.some((f) => f.includes("novembro"))).toBe(false);
  });

  it("contas obrigatórias faltando vêm primeiro, como alerta", () => {
    const p = parecerDoMes({ ...base, faltantes: 2 });
    expect(p[0]).toBe("Atenção: 2 contas obrigatórias ainda não foram lançadas; o resultado está melhor do que deve ficar.");
  });

  it("meta de faturamento: bateu, ficou abaixo, ou projeção no mês aberto", () => {
    expect(parecerDoMes({ ...base, metaReceita: { meta: 9_000_000, projecaoCentavos: null } })).toContain("Bateu a meta de faturamento de R$ 90.000,00.");
    expect(parecerDoMes({ ...base, metaReceita: { meta: 12_500_000, projecaoCentavos: null } })).toContain("Ficou 20% abaixo da meta de faturamento (R$ 125.000,00).");
    expect(parecerDoMes({ ...base, mesAberto: true, metaReceita: { meta: 12_500_000, projecaoCentavos: 13_000_000 } })).toContain("No ritmo atual o mês fecha com R$ 130.000,00 de receita, acima da meta de R$ 125.000,00.");
  });

  it("mês aberto sem projeção (começo do mês): diz quanto falta, não que ficou abaixo", () => {
    const p = parecerDoMes({ ...base, mesAberto: true, metaReceita: { meta: 12_500_000, projecaoCentavos: null } });
    expect(p).toContain("Faltam R$ 25.000,00 para a meta de faturamento de R$ 125.000,00; ainda é cedo para projetar o mês.");
  });

  it("ponto de equilíbrio com folga ou falta", () => {
    const pe = { margemBp: 6_000, fixosCentavos: 4_000_000, faturamentoCentavos: 6_666_667, folgaCentavos: 3_333_333 };
    expect(parecerDoMes({ ...base, pontoEquilibrio: pe })).toContain("Para empatar, a clínica precisa faturar R$ 66.666,67; está R$ 33.333,33 acima disso.");
  });

  it("no máximo 5 frases; sem mês anterior não compara", () => {
    const p = parecerDoMes({ ...base, anterior: null, faltantes: 1, metaReceita: { meta: 9_000_000, projecaoCentavos: null }, pontoEquilibrio: { margemBp: 6_000, fixosCentavos: 1, faturamentoCentavos: 2, folgaCentavos: 3 } });
    expect(p.length).toBeLessThanOrEqual(5);
    expect(p.some((f) => f.includes("novembro"))).toBe(false);
  });

  it("sem movimento no mês: uma frase só", () => {
    const p = parecerDoMes({ ...base, atual: mes(0, 0, 0, 0), anterior: null });
    expect(p).toEqual(["Ainda não há receita nem gasto lançados neste mês."]);
  });
});
