import { describe, expect, it } from "vitest";
import { decodificar, lerCsv, lerData, lerValor } from "./planilha";

describe("lerValor", () => {
  it.each([
    ["1.234,56", 123456],
    ["R$ 1.234,56", 123456],
    ["1234,5", 123450],
    ["300", 30000],
    ["R$300,00", 30000],
  ])("%s = %i centavos", (s, c) => expect(lerValor(s)).toBe(c));
  it.each(["", "abc", "0", "0,00", "-10,00", "1,234.56"])("recusa %j", (s) => expect(lerValor(s)).toBeNull());
});

describe("lerData", () => {
  it.each([
    ["31/12/2026", "2026-12-31"],
    ["5/1/2027", "2027-01-05"],
    ["05/01/27", "2027-01-05"],
    ["2026-12-31", "2026-12-31"],
  ])("%s = %s", (s, d) => expect(lerData(s)).toBe(d));
  it.each(["", "31/02/2026", "2026-13-01", "12/2026", "amanhã", "00/01/2026"])("recusa %j", (s) => expect(lerData(s)).toBeNull());
});

/** Leitor de planilha CSV (3d): o que o Excel brasileiro e as outras ferramentas salvam. */

describe("decodificar", () => {
  it("UTF-8 (com ou sem BOM) e Windows-1252 do Excel brasileiro", () => {
    expect(decodificar(new TextEncoder().encode("﻿João;Ação"))).toBe("João;Ação");
    expect(decodificar(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]))).toBe("João"); // "João" em Windows-1252
  });
});

describe("lerCsv", () => {
  it("separador ; do Excel brasileiro; cabeçalho sem acento e em minúsculas; nº da linha no arquivo", () => {
    expect(lerCsv("Nome;CNPJ/CPF;E-mail\r\nLimpeza Total;12.345.678/0001-95;a@b.com\r\n")).toEqual({
      colunas: ["nome", "cnpj/cpf", "e-mail"],
      linhas: [{ n: 2, campos: { nome: "Limpeza Total", "cnpj/cpf": "12.345.678/0001-95", "e-mail": "a@b.com" } }],
    });
  });

  it("separador vírgula e tabulação; acento no cabeçalho some", () => {
    expect(lerCsv("Razão Social,Telefone\nAçougue Bom,7399").linhas[0].campos).toEqual({ "razao social": "Açougue Bom", telefone: "7399" });
    expect(lerCsv("nome\ttelefone\nX\t1").linhas[0].campos).toEqual({ nome: "X", telefone: "1" });
  });

  it("aspas: separador e quebra de linha dentro do campo, aspas dobradas", () => {
    const r = lerCsv('nome;obs\n"Silva; Souza";"linha 1\nlinha 2"\n"Bar ""do Zé""";x');
    expect(r.linhas.map((l) => l.campos.nome)).toEqual(["Silva; Souza", 'Bar "do Zé"']);
    expect(r.linhas[0].campos.obs).toBe("linha 1\nlinha 2");
    expect(r.linhas[1].n).toBe(4);
  });

  it("pula linha vazia (inclusive só com separadores) mas mantém o nº real; tira espaços das pontas", () => {
    const r = lerCsv("nome;tel\n\n ;\n  Ana  ; 9 \n");
    expect(r.linhas).toEqual([{ n: 4, campos: { nome: "Ana", tel: "9" } }]);
  });

  it("linha com menos colunas fica com o resto vazio; vazio não tem colunas", () => {
    expect(lerCsv("a;b;c\n1").linhas[0].campos).toEqual({ a: "1", b: "", c: "" });
    expect(lerCsv("")).toEqual({ colunas: [], linhas: [] });
  });
});
