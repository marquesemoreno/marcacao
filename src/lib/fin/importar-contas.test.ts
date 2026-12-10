import { describe, expect, it } from "vitest";
import { chaveConta, conferirContas } from "./importar-contas";
import { lerCsv } from "./planilha";

/** 3d-2: importar contas em aberto (a pagar ou a receber) por planilha. Confere antes de gravar. */

const CONTATOS = [
  { id: "c-limp", nome: "Limpeza Total", documento: "11222333000181", contaPadraoId: "p-limp", centroPadraoId: "cc-1" },
  { id: "c-ana", nome: "Dra. Ana", documento: "11144477735", contaPadraoId: null, centroPadraoId: null },
];
const CONTAS = new Map<string, { id: string } | { erro: string }>([
  ["4.2.04", { id: "p-energia" }],
  ["4.2", { erro: "4.2 é um grupo: escolha uma conta que aceita lançamento." }],
]);
const conf = (csv: string, existentes = new Set<string>()) => conferirContas(lerCsv(csv), { contatos: CONTATOS, contas: CONTAS, existentes });
const CAB = "descrição;contato;vencimento;valor;conta;documento\n";

describe("conferirContas", () => {
  it("linha boa: contato pelo nome ou pelo CNPJ/CPF, conta pelo código, emissão e competência pelo vencimento", () => {
    const r = conf(CAB + "Luz dez;limpeza total;10/01/2027;R$ 1.234,56;4.2.04;NF 9\nConsulta;111.444.777-35;05/02/2027;300;4.2.04;");
    expect(r.erro).toBeNull();
    expect(r.linhas).toEqual([
      { n: 2, status: "NOVO", descricao: "Luz dez", dados: { descricao: "Luz dez", contraparteId: "c-limp", vencimento: "2027-01-10", emissao: "2027-01-10", competencia: "2027-01", valorCentavos: 123456, contaId: "p-energia", centroCustoId: "cc-1", documentoNumero: "NF 9" } },
      { n: 3, status: "NOVO", descricao: "Consulta", dados: { descricao: "Consulta", contraparteId: "c-ana", vencimento: "2027-02-05", emissao: "2027-02-05", competencia: "2027-02", valorCentavos: 30000, contaId: "p-energia", centroCustoId: null, documentoNumero: null } },
    ]);
  });

  it("sem conta usa a conta padrão do contato; sem descrição usa o nome do contato; emissão e competência da planilha", () => {
    const r = conf("contato;vencimento;valor;emissao;competencia\nLimpeza Total;10/01/2027;50,00;15/12/2026;11/2026");
    expect(r.linhas[0].dados).toMatchObject({ descricao: "Limpeza Total", contaId: "p-limp", emissao: "2026-12-15", competencia: "2026-11" });
  });

  it("erros por linha", () => {
    const r = conf(
      CAB +
        ["Sem data;;;10,00;4.2.04;", "Data ruim;;31/02/2027;10,00;4.2.04;", "Sem valor;;10/01/2027;0;4.2.04;", "Grupo;;10/01/2027;10,00;4.2;", "Inventada;;10/01/2027;10,00;9.9.99;", "Sem conta;;10/01/2027;10,00;;", "Quem?;Fulano de Tal;10/01/2027;10,00;4.2.04;", ";;10/01/2027;10,00;4.2.04;"].join("\n"),
    );
    expect(r.linhas.map((l) => l.motivo)).toEqual([
      "Vencimento inválido (use dd/mm/aaaa).",
      "Vencimento inválido (use dd/mm/aaaa).",
      "Valor inválido (use 1.234,56).",
      "4.2 é um grupo: escolha uma conta que aceita lançamento.",
      "A conta 9.9.99 não existe no plano.",
      "Falta a conta do plano.",
      "Contato não cadastrado: Fulano de Tal. Importe os contatos primeiro.",
      "Falta a descrição.",
    ]);
    expect(r.linhas.every((l) => l.status === "ERRO")).toBe(true);
  });

  it("competência inválida é erro", () => {
    expect(conf("descricao;vencimento;valor;conta;competencia\nX;10/01/2027;10,00;4.2.04;13/2026").linhas[0].motivo).toBe("Competência inválida (use mm/aaaa).");
  });

  it("já lançada (mesmo contato, vencimento, valor e documento) e repetida na planilha ficam de fora", () => {
    const ja = new Set([chaveConta("c-limp", "2027-01-10", 123456, "NF 9")]);
    const r = conf(CAB + "Luz;Limpeza Total;10/01/2027;1.234,56;4.2.04;NF 9\nLuz;Limpeza Total;10/01/2027;1.234,56;4.2.04;NF 10\nLuz de novo;Limpeza Total;10/01/2027;1234,56;4.2.04;NF 10", ja);
    expect(r.linhas.map((l) => [l.status, l.motivo])).toEqual([
      ["JA_EXISTE", "Já lançada."],
      ["NOVO", undefined],
      ["REPETIDO", "Repete a linha 3."],
    ]);
  });

  it("colunas obrigatórias, planilha vazia e teto de 200 linhas", () => {
    expect(conf("descricao;valor\nx;1").erro).toBe("A planilha precisa das colunas “vencimento” e “valor”.");
    expect(conf("descricao;vencimento\nx;10/01/2027").erro).toBe("A planilha precisa das colunas “vencimento” e “valor”.");
    expect(conf(CAB).erro).toBe("A planilha não tem nenhuma linha.");
    expect(conf(CAB + "x;;10/01/2027;1,00;4.2.04;\n".repeat(201)).erro).toBe("Até 200 contas por planilha.");
    expect(conf(CAB + "x;;10/01/2027;1,00;4.2.04;\n".repeat(200)).erro).toBeNull();
  });
});
