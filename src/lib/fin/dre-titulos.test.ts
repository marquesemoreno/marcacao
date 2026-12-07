import { describe, it, expect } from "vitest";
import { linhasDosPagamentos, linhasDosTitulos } from "./dre-titulos";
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

describe("juros, multa e desconto dos pagamentos na DRE (2a)", () => {
  const pg = (juros: number, multa: number, desconto: number) => ({ jurosCentavos: juros, multaCentavos: multa, descontoCentavos: desconto });

  it("juros + multa somam em 5.1 (despesa); desconto obtido vai para 5.6 como receita", () => {
    const r = linhasDosPagamentos([pg(1000, 200, 0), pg(300, 0, 500)]);
    expect(r.linhas).toEqual([
      { contaId: "conecta-baixa:5.1", contaNome: "Juros e multas pagos", tipo: "P", centavos: 1500 },
      { contaId: "conecta-baixa:5.6:r", contaNome: "Descontos obtidos", tipo: "R", centavos: 500 },
    ]);
    const dre = buildDre(r.linhas, r.mapa);
    expect(dre.naoClassificado.contas).toHaveLength(0);
    expect(dre.secoes.find((s) => s.codigo === "5")!.centavos).toBe(-1000);
  });

  it("pagamento sem juros, multa nem desconto não cria linha", () => {
    expect(linhasDosPagamentos([pg(0, 0, 0)]).linhas).toEqual([]);
    expect(linhasDosPagamentos([pg(0, 0, 700)]).linhas.map((l) => l.contaId)).toEqual(["conecta-baixa:5.6:r"]);
  });
});

describe("recebimentos de contas a receber na DRE (2e-2)", () => {
  const rc = (juros: number, multa: number, desconto: number) => ({ natureza: "RECEBER", jurosCentavos: juros, multaCentavos: multa, descontoCentavos: desconto });
  it("juros e multa recebidos são receita em 5.6; desconto concedido é dedução em 2.3", () => {
    const r = linhasDosPagamentos([rc(1000, 200, 0), rc(0, 0, 500), { jurosCentavos: 300, multaCentavos: 0, descontoCentavos: 0 }]);
    expect(r.linhas).toEqual([
      { contaId: "conecta-baixa:5.1", contaNome: "Juros e multas pagos", tipo: "P", centavos: 300 },
      { contaId: "conecta-receb:5.6:r", contaNome: "Juros e multas recebidos", tipo: "R", centavos: 1200 },
      { contaId: "conecta-receb:2.3", contaNome: "Descontos concedidos", tipo: "P", centavos: 500 },
    ]);
    const dre = buildDre(r.linhas, r.mapa);
    expect(dre.naoClassificado.contas).toHaveLength(0);
    expect(dre.secoes.find((s) => s.codigo === "5")!.centavos).toBe(900);
    expect(dre.secoes.find((s) => s.codigo === "2")!.centavos).toBe(-500);
  });
});
