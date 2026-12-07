import { describe, expect, it } from "vitest";
import { conferirContatos } from "./importar-contatos";
import { lerCsv } from "./planilha";

/** 3d-1: importar contatos por planilha. Confere tudo antes de gravar. */

const CNPJ = "11.222.333/0001-81";
const CPF = "529.982.247-25";
const conf = (csv: string, existentes: { nome: string; documento: string | null }[] = []) => conferirContatos(lerCsv(csv), existentes);

describe("conferirContatos", () => {
  it("linha boa vira NOVO com os dados limpos; tipo pelo código ou pelo nome, padrão Fornecedor", () => {
    const r = conf(`Razão Social;Tipo;CNPJ/CPF;E-mail;Telefone\nLimpeza Total;;${CNPJ};contato@limpeza.com;(73) 99999-0000\nDra. Ana;Profissional;${CPF};;\nUnimed;CONVENIO;;;\nRede;adquirente;;;`);
    expect(r.erro).toBeNull();
    expect(r.linhas).toEqual([
      { n: 2, status: "NOVO", nome: "Limpeza Total", dados: { tipo: "FORNECEDOR", nome: "Limpeza Total", documento: { tipo: "CNPJ", valor: "11222333000181" }, email: "contato@limpeza.com", telefone: "(73) 99999-0000" } },
      { n: 3, status: "NOVO", nome: "Dra. Ana", dados: { tipo: "PROFISSIONAL", nome: "Dra. Ana", documento: { tipo: "CPF", valor: "52998224725" }, email: null, telefone: null } },
      { n: 4, status: "NOVO", nome: "Unimed", dados: { tipo: "CONVENIO", nome: "Unimed", documento: null, email: null, telefone: null } },
      { n: 5, status: "NOVO", nome: "Rede", dados: { tipo: "ADQUIRENTE", nome: "Rede", documento: null, email: null, telefone: null } },
    ]);
  });

  it("erros por linha: sem nome, documento inválido, e-mail inválido, tipo desconhecido", () => {
    const r = conf("nome;documento;email;tipo\n;;;\n;123;;\nA;12345678901;;\nB;;x@;\nC;;;Marciano");
    expect(r.linhas.map((l) => [l.n, l.status, l.motivo])).toEqual([
      [3, "ERRO", "Falta o nome."],
      [4, "ERRO", "CPF ou CNPJ inválido."],
      [5, "ERRO", "E-mail inválido."],
      [6, "ERRO", "Tipo desconhecido: Marciano."],
    ]);
  });

  it("já existe: mesmo documento (com ou sem pontuação) ou, sem documento, mesmo nome sem ligar para acento e maiúscula", () => {
    const r = conf(`nome;cnpj\nOutro Nome;${CNPJ}\nACOUGUE BOM;\nAçougue Bom Ltda;`, [
      { nome: "Limpeza", documento: "11222333000181" },
      { nome: "Açougue Bom", documento: null },
    ]);
    expect(r.linhas.map((l) => [l.status, l.motivo])).toEqual([
      ["JA_EXISTE", "Já cadastrado (Limpeza)."],
      ["JA_EXISTE", "Já cadastrado (Açougue Bom)."],
      ["NOVO", undefined],
    ]);
  });

  it("com documento, nome igual de outro documento é contato novo", () => {
    expect(conf(`nome;cnpj\nLimpeza;${CNPJ}`, [{ nome: "Limpeza", documento: "99888777000100" }]).linhas[0].status).toBe("NOVO");
  });

  it("repetido dentro da própria planilha: só a primeira entra", () => {
    const r = conf(`nome;cpf\nAna;${CPF}\nAna Souza;52998224725\nBia;\nbia;`);
    expect(r.linhas.map((l) => [l.n, l.status, l.motivo])).toEqual([
      [2, "NOVO", undefined],
      [3, "REPETIDO", "Repete a linha 2."],
      [4, "NOVO", undefined],
      [5, "REPETIDO", "Repete a linha 4."],
    ]);
  });

  it("sem coluna de nome, vazia ou grande demais: erro da planilha toda", () => {
    expect(conf("cnpj;email\n1;2").erro).toBe("A planilha precisa de uma coluna “nome”.");
    expect(conf("nome").erro).toBe("A planilha não tem nenhuma linha.");
    expect(conf("nome\n" + "x\n".repeat(2001)).erro).toBe("Até 2.000 linhas por planilha.");
    expect(conf("nome\n" + "x\n".repeat(2000)).erro).toBeNull();
  });

  it("nome longo é cortado em 200 caracteres", () => {
    expect(conf("nome\n" + "a".repeat(250)).linhas[0].nome).toHaveLength(200);
  });
});
