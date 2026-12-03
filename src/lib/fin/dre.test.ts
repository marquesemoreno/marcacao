import { describe, it, expect } from "vitest";
import { buildDre, parseBridgeDreLines, type SourceLine } from "./dre";

const line = (contaId: string, tipo: "R" | "P", centavos: number, contaNome = contaId): SourceLine => ({ contaId, contaNome, tipo, centavos });

describe("buildDre", () => {
  // Exemplo trabalhado à mão (R$):
  // receita: particular 50.000 + convênio 30.000 = 80.000
  // deduções: impostos 6.000 → receita líquida 74.000
  // custos: repasse 20.000 + MDR 1.000 → margem 53.000
  // despesas: folha 25.000 + aluguel 8.000 → EBITDA 20.000
  // financeiro: tarifas 500, rendimento 200 → −300; IR 2.000 → resultado 17.700
  const linhas = [
    line("10", "R", 5_000_000, "Convênio Particular"),
    line("11", "R", 3_000_000, "Convênio SUS"),
    line("20", "P", 600_000, "ISS"),
    line("30", "P", 2_000_000, "Honorários Médicos"),
    line("31", "P", 100_000, "Taxa cartão"),
    line("40", "P", 2_500_000, "Salários"),
    line("41", "P", 800_000, "Aluguel"),
    line("50", "P", 50_000, "Tarifas bancárias"),
    line("51", "R", 20_000, "Rendimentos"),
    line("60", "P", 200_000, "IRPJ"),
  ];
  const mapa = { "10": "1.1", "11": "1.2", "20": "2.1", "30": "3.1", "31": "3.3", "40": "4.1.01", "41": "4.2.01", "50": "5.2", "51": "5.5", "60": "6" };

  it("fecha os subtotais da DRE de clínica", () => {
    const dre = buildDre(linhas, mapa);
    expect(dre.subtotais).toEqual({
      receitaBruta: 8_000_000,
      receitaLiquida: 7_400_000,
      margemContribuicao: 5_300_000,
      ebitda: 2_000_000,
      resultadoLiquido: 1_770_000,
    });
  });

  it("mostra cada conta do plano padrão com o valor somado das contas do sistema", () => {
    const dre = buildDre([...linhas, line("12", "R", 1_000_000)], { ...mapa, "12": "1.2" });
    const receita = dre.secoes.find((s) => s.codigo === "1");
    expect(receita?.centavos).toBe(9_000_000);
    expect(receita?.linhas.find((l) => l.codigo === "1.2")).toMatchObject({ nome: "Consultas convênio", centavos: 4_000_000 });
    expect(dre.secoes.map((s) => s.codigo)).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("separa o que não foi classificado, e conta para classificar ligada a conta de grupo também", () => {
    const dre = buildDre([line("10", "R", 100), line("99", "P", 300, "Diversos"), line("98", "P", 50, "Grupo")], { "10": "1.1", "98": "4" });
    expect(dre.naoClassificado.contas).toEqual([
      { contaId: "99", contaNome: "Diversos", tipo: "P", centavos: 300 },
      { contaId: "98", contaNome: "Grupo", tipo: "P", centavos: 50 },
    ]);
    expect(dre.subtotais.resultadoLiquido).toBe(100);
  });

  it("não operacional e transferência ficam fora do resultado", () => {
    const dre = buildDre([line("10", "R", 1000), line("70", "P", 400), line("80", "P", 999)], { "10": "1.1", "70": "7.1", "80": "8" });
    expect(dre.subtotais.resultadoLiquido).toBe(1000);
    expect(dre.foraDaDre).toEqual({ naoOperacionalCentavos: -400, transferenciasCentavos: -999 });
  });
});

describe("parseBridgeDreLines", () => {
  it("converte [id, nome, tipo, reais] para centavos e descarta linha quebrada", () => {
    const { linhas, descartadas } = parseBridgeDreLines([["12", "Salários", "P", 1234.5], ["13", "", "R", 10], ["14", "X", "Z", 1], "lixo"]);
    expect(linhas).toEqual([{ contaId: "12", contaNome: "Salários", tipo: "P", centavos: 123450 }]);
    expect(descartadas).toBe(3);
  });
});
