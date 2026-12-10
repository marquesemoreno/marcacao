import { describe, expect, it } from "vitest";
import { metasPorConta } from "./metas-contas";

const secoes = [
  { codigo: "1", linhas: [{ codigo: "1.1", centavos: 80_000 }, { codigo: "1.2", centavos: 20_000 }] },
  { codigo: "4", linhas: [{ codigo: "4.2.01", centavos: -3_000 }, { codigo: "4.2.02", centavos: -1_000 }, { codigo: "4.20", centavos: -9_000 }] },
];
const nomes = { "1.1": "Consultas", "4.2": "Material", "4.3": "Aluguel" };

describe("metasPorConta", () => {
  it("gasto: soma a conta e as filhas, não passar do teto", () => {
    const [m] = metasPorConta([{ mes: "PADRAO", contaCodigo: "4.2", valorCentavos: 3_500 }], "2026-11", secoes, nomes);
    expect(m).toMatchObject({ contaCodigo: "4.2", nome: "4.2 Material", propria: false, sentido: "NAO_PASSAR", real: 4_000, meta: 3_500, situacao: "ESTOUROU" });
  });

  it("receita: alcançar", () => {
    const [m] = metasPorConta([{ mes: "2026-11", contaCodigo: "1.1", valorCentavos: 70_000 }], "2026-11", secoes, nomes);
    expect(m).toMatchObject({ sentido: "ALCANCAR", real: 80_000, situacao: "ATINGIDA", propria: true });
  });

  it("a meta do mês vence a padrão da mesma conta; conta sem lançamento tem real 0", () => {
    const r = metasPorConta(
      [
        { mes: "PADRAO", contaCodigo: "4.2", valorCentavos: 1 },
        { mes: "2026-11", contaCodigo: "4.2", valorCentavos: 5_000 },
        { mes: "2026-10", contaCodigo: "4.3", valorCentavos: 5_000 },
        { mes: "PADRAO", contaCodigo: "4.3", valorCentavos: 2_000 },
      ],
      "2026-11",
      secoes,
      nomes,
    );
    expect(r.map((m) => [m.contaCodigo, m.meta, m.real, m.situacao])).toEqual([
      ["4.2", 5_000, 4_000, "DENTRO"],
      ["4.3", 2_000, 0, "DENTRO"],
    ]);
  });

  it("mês aberto projeta no ritmo", () => {
    const [m] = metasPorConta([{ mes: "PADRAO", contaCodigo: "4.2", valorCentavos: 6_000 }], "2026-11", secoes, nomes, { dia: 10, diasNoMes: 30 });
    expect(m.projecaoCentavos).toBe(12_000);
    expect(m.situacao).toBe("VAI_ESTOURAR");
  });
});
