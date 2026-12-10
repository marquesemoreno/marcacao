import { describe, expect, it } from "vitest";
import { celula, csv, docContato, linhasCaixa, linhasCompetencia, nomesUnicos, type ApExport, type MovExport } from "./exportar-contador";

/** 3e: planilhas do mês para o contador (caixa e competência) e o pacote. */

describe("celula", () => {
  it("texto com ; aspas ou quebra de linha vai entre aspas; número e vazio passam", () => {
    expect(celula("Luz; água")).toBe('"Luz; água"');
    expect(celula('Bar "do Zé"')).toBe('"Bar ""do Zé"""');
    expect(celula("linha 1\nlinha 2")).toBe('"linha 1\nlinha 2"');
    expect(celula("Normal")).toBe("Normal");
    expect(celula(null)).toBe("");
  });
  it("começo com = + - @ (ou tab) vira texto, para o Excel não rodar fórmula", () => {
    expect(celula("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(celula("+55 73")).toBe("'+55 73");
    expect(celula("@soma")).toBe("'@soma");
    expect(celula("-desconto")).toBe("'-desconto");
    expect(celula("-1.234,56")).toBe("-1.234,56");
  });
});

describe("csv", () => {
  it("BOM para o Excel, ; entre colunas, quebra de linha do Windows", () => {
    expect(csv(["A", "B"], [["1", null]])).toBe("﻿A;B\r\n1;\r\n");
  });
});

describe("docContato", () => {
  it("CNPJ completo e formatado; CPF só com os 2 últimos dígitos", () => {
    expect(docContato({ documento: "11222333000181", cpfFinal: null })).toBe("11.222.333/0001-81");
    expect(docContato({ documento: null, cpfFinal: "25" })).toBe("***.***.***-25");
    expect(docContato(null)).toBe("");
    expect(docContato({ documento: "EX-123", cpfFinal: null })).toBe("EX-123");
  });
});

const titulo = { descricao: "Luz dezembro", documentoNumero: "NF 9", contato: "Coelba", contatoDoc: "11.222.333/0001-81" };
const mov = (m: Partial<MovExport>): MovExport => ({ data: "2026-12-10", banco: "Itaú PJ", tipo: "BAIXA", tipoBase: "BAIXA", valorCentavos: -10_000, jurosCentavos: 0, multaCentavos: 0, descontoCentavos: 0, descricao: null, conciliado: true, titulo: null, rateio: [], ...m });

describe("linhasCaixa", () => {
  it("pagamento rateado: uma linha por conta, centavos fecham na última; juros/multa/desconto só na primeira", () => {
    const l = linhasCaixa([
      mov({
        valorCentavos: -10_001,
        jurosCentavos: 150,
        multaCentavos: 200,
        descontoCentavos: 50,
        titulo,
        rateio: [
          { conta: "4.2.04 Energia", centro: "Sede", valorCentavos: 5_000 },
          { conta: "4.2.04 Energia", centro: "Filial", valorCentavos: 5_000 },
        ],
      }),
    ]);
    expect(l).toEqual([
      ["10/12/2026", "Itaú PJ", "Pagamento", "Luz dezembro", "Coelba", "11.222.333/0001-81", "NF 9", "4.2.04 Energia", "Sede", "-50,00", "1,50", "2,00", "0,50", "Sim"],
      ["10/12/2026", "Itaú PJ", "Pagamento", "Luz dezembro", "Coelba", "11.222.333/0001-81", "NF 9", "4.2.04 Energia", "Filial", "-50,01", "", "", "", "Sim"],
    ]);
  });

  it("recebimento, tarifa, transferência e sem conta; descrição do movimento quando não há conta", () => {
    const l = linhasCaixa([
      mov({ valorCentavos: 30_000, titulo: { ...titulo, descricao: "Aluguel sala" }, rateio: [{ conta: "1.5 Outras receitas", centro: null, valorCentavos: 30_000 }] }),
      mov({ tipo: "TARIFA", tipoBase: "TARIFA", valorCentavos: -1_290, descricao: "TARIFA PIX", conciliado: false }),
      mov({ tipo: "TRANSFERENCIA", tipoBase: "TRANSFERENCIA", valorCentavos: -50_000, descricao: "Para aplicação" }),
      mov({ tipo: "AJUSTE", tipoBase: "AJUSTE", valorCentavos: 700, descricao: "Ajuste" }),
    ]);
    expect(l.map((r) => [r[2], r[3], r[7], r[9], r[13]])).toEqual([
      ["Recebimento", "Aluguel sala", "1.5 Outras receitas", "300,00", "Sim"],
      ["Tarifa", "TARIFA PIX", "Tarifas bancárias", "-12,90", "Não"],
      ["Transferência", "Para aplicação", "", "-500,00", "Sim"],
      ["Ajuste", "Ajuste", "Sem conta do plano", "7,00", "Sim"],
    ]);
  });

  it("estorno: tipo Estorno, sinal invertido, classificado como o pagamento que desfaz", () => {
    const l = linhasCaixa([mov({ tipo: "ESTORNO", tipoBase: "BAIXA", valorCentavos: 10_000, titulo, rateio: [{ conta: "4.2.04 Energia", centro: null, valorCentavos: 10_000 }] })]);
    expect(l[0].slice(2, 10)).toEqual(["Estorno", "Luz dezembro", "Coelba", "11.222.333/0001-81", "NF 9", "4.2.04 Energia", "", "100,00"]);
    const tarifa = linhasCaixa([mov({ tipo: "ESTORNO", tipoBase: "TARIFA", valorCentavos: 1_290, descricao: "Estorno tarifa" })]);
    expect([tarifa[0][2], tarifa[0][7]]).toEqual(["Estorno", "Tarifas bancárias"]);
  });
});

const ap = (a: Partial<ApExport>): ApExport => ({ competencia: "2026-12", natureza: "PAGAR", emissao: "2026-12-01", vencimento: "2027-01-10", descricao: "IPTU", contato: "Prefeitura", contatoDoc: "", documentoNumero: null, conta: "4.2.02 IPTU", centro: null, valorCentavos: 10_000, etapa: "APROVADO", status: "ABERTO", ...a });

describe("linhasCompetencia", () => {
  it("só conta aprovada para frente (como a DRE); a pagar negativa, a receber positiva; situação em palavras", () => {
    const l = linhasCompetencia([
      ap({}),
      ap({ natureza: "RECEBER", descricao: "Aluguel", conta: "1.5 Outras", valorCentavos: 30_000, status: "PARCIAL", etapa: "APROVADO" }),
      ap({ status: "QUITADO", etapa: "PAGO", vencimento: null }),
      ap({ etapa: "RASCUNHO" }),
      ap({ etapa: "AGUARDANDO_APROVACAO" }),
      ap({ etapa: "REJEITADO" }),
      ap({ etapa: "CANCELADO" }),
    ]);
    expect(l).toEqual([
      ["12/2026", "A pagar", "01/12/2026", "10/01/2027", "IPTU", "Prefeitura", "", "", "4.2.02 IPTU", "", "-100,00", "Em aberto"],
      ["12/2026", "A receber", "01/12/2026", "10/01/2027", "Aluguel", "Prefeitura", "", "", "1.5 Outras", "", "300,00", "Recebida em parte"],
      ["12/2026", "A pagar", "01/12/2026", "", "IPTU", "Prefeitura", "", "", "4.2.02 IPTU", "", "-100,00", "Paga"],
    ]);
  });
});

describe("nomesUnicos", () => {
  it("nome repetido ganha (2), (3) antes da extensão; barra vira traço", () => {
    expect(nomesUnicos(["extrato.pdf", "extrato.pdf", "folha", "folha", "a/b.csv", "extrato.pdf"])).toEqual(["extrato.pdf", "extrato (2).pdf", "folha", "folha (2)", "a-b.csv", "extrato (3).pdf"]);
  });
});
