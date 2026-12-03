import { describe, expect, it } from "vitest";
import { compararCodigo, normalizarPalavras, proximoCodigo, trocarContasRateioPadrao, validarEdicao } from "./plano-contas";

describe("proximoCodigo", () => {
  it("dentro de um subgrupo: dois dígitos, o próximo depois do maior", () => {
    expect(proximoCodigo("4.2", ["4", "4.2", "4.2.01", "4.2.09", "4.3.10"])).toBe("4.2.10");
  });

  it("dentro de uma raiz: o próximo número, sem zero à esquerda", () => {
    expect(proximoCodigo("5", ["5", "5.1", "5.6", "5.10"])).toBe("5.11");
    expect(proximoCodigo("1", ["1", "1.7", "1.2.01"])).toBe("1.8");
  });

  it("grupo ainda sem filhas começa em 1 (ou 01 no 3º nível)", () => {
    expect(proximoCodigo("9", ["9"])).toBe("9.1");
    expect(proximoCodigo("9.1", ["9", "9.1"])).toBe("9.1.01");
  });

  it("não passa do 3º nível nem do 99", () => {
    expect(proximoCodigo("4.2.01", ["4.2.01"])).toBeNull();
    expect(proximoCodigo("4.2", ["4.2", "4.2.99"])).toBeNull();
  });
});

describe("compararCodigo", () => {
  it("ordena como número em cada nível: 1.2 antes de 1.10, 4.2.09 antes de 4.2.10", () => {
    expect(["1.10", "4.2.10", "1.2", "4.2.09", "1", "4"].sort(compararCodigo)).toEqual(["1", "1.2", "1.10", "4", "4.2.09", "4.2.10"]);
  });
});

describe("normalizarPalavras", () => {
  it("separa por vírgula ou quebra de linha, tira acento, minúsculas, sem repetir nem vazio", () => {
    expect(normalizarPalavras("Água,  ÁGUA\nEmbasa , , esgoto")).toEqual(["agua", "embasa", "esgoto"]);
  });

  it("no máximo 20 palavras de até 40 letras", () => {
    const muitas = Array.from({ length: 30 }, (_, i) => `p${i}`).join(",");
    expect(normalizarPalavras(muitas)).toHaveLength(20);
    expect(normalizarPalavras("a".repeat(60))[0]).toHaveLength(40);
  });
});

describe("validarEdicao", () => {
  const folha = { aceitaLancamento: true, papelSistema: null, grupoDre: "DESPESA_OCUPACAO", tipoFluxo: "FIXO" };

  it("renomear e mexer em palavras-chave: sempre pode", () => {
    expect(validarEdicao(folha, { nome: "Aluguel da sala" }, true)).toBeNull();
  });

  it("grupo da DRE ou tipo de fluxo: só se a conta nunca teve lançamento", () => {
    expect(validarEdicao(folha, { grupoDre: "DESPESA_ADMIN" }, false)).toBeNull();
    expect(validarEdicao(folha, { grupoDre: "DESPESA_ADMIN" }, true)).toMatch(/já tem lançamento/);
    expect(validarEdicao(folha, { tipoFluxo: "VARIAVEL" }, true)).toMatch(/já tem lançamento/);
    // Mandar o mesmo valor não é mudança.
    expect(validarEdicao(folha, { grupoDre: "DESPESA_OCUPACAO", tipoFluxo: "FIXO" }, true)).toBeNull();
  });

  it("conta do sistema não desativa nem muda de grupo ou tipo de fluxo", () => {
    const sistema = { ...folha, papelSistema: "TAXA_CARTAO" };
    expect(validarEdicao(sistema, { ativo: false }, false)).toMatch(/do sistema/);
    expect(validarEdicao(sistema, { grupoDre: "DESPESA_ADMIN" }, false)).toMatch(/do sistema/);
    expect(validarEdicao(sistema, { nome: "Taxas da maquininha" }, false)).toBeNull();
  });

  it("só conta final se desativa; valores fora da lista são recusados", () => {
    expect(validarEdicao({ ...folha, aceitaLancamento: false }, { ativo: false }, false)).toMatch(/grupo/);
    expect(validarEdicao({ ...folha, aceitaLancamento: false, tipoFluxo: null }, { tipoFluxo: "FIXO" }, false)).toMatch(/Grupo não tem tipo de fluxo/);
    expect(validarEdicao(folha, { grupoDre: "LUCRO" }, false)).toMatch(/inválido/);
    expect(validarEdicao(folha, { tipoFluxo: "OUTRO" }, false)).toMatch(/inválido/);
    expect(validarEdicao(folha, { nome: "  " }, false)).toMatch(/nome/i);
  });
});

describe("trocarContasRateioPadrao", () => {
  it("troca a conta no campo, no nome padrao:<conta> e em cada linha; o resto fica igual", () => {
    const mapa = new Map([["velha", "nova"]]);
    expect(
      trocarContasRateioPadrao(
        { nome: "padrao:velha", contaId: "velha", linhas: [{ contaId: "velha", centroCustoId: "c1", bp: 7000 }, { contaId: "outra", centroCustoId: "c2", bp: 3000 }] },
        mapa,
      ),
    ).toEqual({ nome: "padrao:nova", contaId: "nova", linhas: [{ contaId: "nova", centroCustoId: "c1", bp: 7000 }, { contaId: "outra", centroCustoId: "c2", bp: 3000 }] });
  });

  it("nome escolhido pela pessoa não muda; linhas que não são lista viram lista vazia", () => {
    const r = trocarContasRateioPadrao({ nome: "Energia 70/30", contaId: null, linhas: null }, new Map([["velha", "nova"]]));
    expect(r).toEqual({ nome: "Energia 70/30", contaId: null, linhas: [] });
  });
});
