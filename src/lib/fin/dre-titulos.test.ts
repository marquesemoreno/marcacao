import { describe, it, expect } from "vitest";
import { linhasDosTitulos } from "./dre-titulos";
import { buildDre } from "./dre";

const ap = (etapa: string, codigo: string, centavos: number, natureza = "PAGAR") => ({ etapa, natureza, codigo, nome: `Conta ${codigo}`, centavos });

describe("contas lançadas no Conecta na DRE de competência", () => {
  it("aprovada, agendada e paga entram; rascunho e aguardando ficam como previsto; cancelada some", () => {
    const r = linhasDosTitulos([
      ap("APROVADO", "4.2", 10000),
      ap("PAGO", "4.2", 5000),
      ap("AGENDADO", "4.3", 2000),
      ap("AGUARDANDO_APROVACAO", "4.2", 7000),
      ap("RASCUNHO", "4.4", 1000),
      ap("REJEITADO", "4.4", 500),
      ap("CANCELADO", "4.2", 99999),
    ]);
    expect(r.lancadoCentavos).toBe(17000);
    expect(r.previstoCentavos).toBe(8500);
    expect(r.linhas).toEqual([
      { contaId: "conecta:4.2", contaNome: "Conta 4.2", tipo: "P", centavos: 15000 },
      { contaId: "conecta:4.3", contaNome: "Conta 4.3", tipo: "P", centavos: 2000 },
    ]);
  });

  it("IPTU 1/12 entra na seção de despesas da DRE", () => {
    const r = linhasDosTitulos([ap("APROVADO", "4.2.03", 10000)]);
    const dre = buildDre(r.linhas, r.mapa);
    expect(dre.secoes.find((s) => s.codigo === "4")!.centavos).toBe(-10000);
    expect(dre.naoClassificado.contas).toHaveLength(0);
  });

  it("título a receber soma como receita", () => {
    const r = linhasDosTitulos([ap("APROVADO", "1.1", 3000, "RECEBER")]);
    expect(r.linhas[0].tipo).toBe("R");
  });
});
