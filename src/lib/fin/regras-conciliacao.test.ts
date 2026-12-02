import { describe, expect, it } from "vitest";
import { aplicarRegras, regraBate, textoParaRegra, validarRegra, type RegraConciliacao } from "./regras-conciliacao";

const base: RegraConciliacao = {
  id: "r1",
  nome: "Tarifa",
  ordem: 1,
  ativa: true,
  contaBancariaId: null,
  sentido: "AMBOS",
  juncao: "TODAS",
  condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: "tarifa" }],
  acao: "TARIFA",
};
const linha = (o: Partial<{ id: string; contaBancariaId: string; valorCentavos: number; descricao: string | null; documento: string | null }> = {}) => ({
  id: "l1",
  contaBancariaId: "c1",
  valorCentavos: -1290,
  descricao: "TARIFA PACOTE SERVIÇOS",
  documento: null,
  ...o,
});

describe("regraBate", () => {
  it("descrição contém, sem diferenciar maiúscula nem acento", () => {
    expect(regraBate(base, linha({ descricao: "Tarifa pacote" }))).toBe(true);
    expect(regraBate({ ...base, condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: "servicos" }] }, linha())).toBe(true);
    expect(regraBate(base, linha({ descricao: "PIX ENVIADO" }))).toBe(false);
    expect(regraBate(base, linha({ descricao: null }))).toBe(false);
  });

  it("descrição igual ignora espaços sobrando", () => {
    const r = { ...base, condicoes: [{ campo: "DESCRICAO" as const, operador: "IGUAL" as const, texto: "tarifa pacote serviços" }] };
    expect(regraBate(r, linha({ descricao: "  TARIFA  PACOTE SERVICOS " }))).toBe(true);
    expect(regraBate(r, linha({ descricao: "TARIFA PACOTE SERVICOS 2" }))).toBe(false);
  });

  it("documento", () => {
    const r = { ...base, condicoes: [{ campo: "DOCUMENTO" as const, operador: "IGUAL" as const, texto: "123" }] };
    expect(regraBate(r, linha({ documento: "123" }))).toBe(true);
    expect(regraBate(r, linha({ documento: "1234" }))).toBe(false);
  });

  it("valor compara o valor sem sinal", () => {
    const igual = { ...base, condicoes: [{ campo: "VALOR" as const, operador: "IGUAL" as const, centavos: 1290 }] };
    expect(regraBate(igual, linha())).toBe(true);
    const maior = { ...base, condicoes: [{ campo: "VALOR" as const, operador: "MAIOR" as const, centavos: 1000 }] };
    expect(regraBate(maior, linha())).toBe(true);
    const menor = { ...base, condicoes: [{ campo: "VALOR" as const, operador: "MENOR" as const, centavos: 1000 }] };
    expect(regraBate(menor, linha())).toBe(false);
    const entre = { ...base, condicoes: [{ campo: "VALOR" as const, operador: "ENTRE" as const, centavos: 1000, centavosAte: 1290 }] };
    expect(regraBate(entre, linha())).toBe(true);
    expect(regraBate(entre, linha({ valorCentavos: -1291 }))).toBe(false);
  });

  it("CNPJ/CPF acha os dígitos com ou sem pontuação na descrição ou no documento", () => {
    const r = { ...base, condicoes: [{ campo: "CNPJ_CPF" as const, operador: "CONTEM" as const, texto: "12.345.678/0001-90" }] };
    expect(regraBate(r, linha({ descricao: "PIX ENVIADO 12.345.678/0001-90 ENERGIA" }))).toBe(true);
    expect(regraBate(r, linha({ descricao: "PIX", documento: "12345678000190" }))).toBe(true);
    expect(regraBate(r, linha({ descricao: "PIX 12345678000191" }))).toBe(false);
  });

  it("sentido: SAIDA só pega valor negativo, ENTRADA só positivo", () => {
    expect(regraBate({ ...base, sentido: "SAIDA" }, linha())).toBe(true);
    expect(regraBate({ ...base, sentido: "ENTRADA" }, linha())).toBe(false);
    expect(regraBate({ ...base, sentido: "ENTRADA" }, linha({ valorCentavos: 500 }))).toBe(true);
  });

  it("conta bancária, quando a regra tem uma", () => {
    expect(regraBate({ ...base, contaBancariaId: "c1" }, linha())).toBe(true);
    expect(regraBate({ ...base, contaBancariaId: "c2" }, linha())).toBe(false);
  });

  it("junção TODAS × QUALQUER", () => {
    const conds = [
      { campo: "DESCRICAO" as const, operador: "CONTEM" as const, texto: "tarifa" },
      { campo: "VALOR" as const, operador: "MAIOR" as const, centavos: 5000 },
    ];
    expect(regraBate({ ...base, condicoes: conds, juncao: "TODAS" }, linha())).toBe(false);
    expect(regraBate({ ...base, condicoes: conds, juncao: "QUALQUER" }, linha())).toBe(true);
  });

  it("regra desligada ou sem condição não pega nada", () => {
    expect(regraBate({ ...base, ativa: false }, linha())).toBe(false);
    expect(regraBate({ ...base, condicoes: [] }, linha())).toBe(false);
  });
});

describe("aplicarRegras", () => {
  it("a primeira regra pela ordem vence; linha sem regra fica de fora", () => {
    const regras: RegraConciliacao[] = [
      { ...base, id: "geral", ordem: 2, acao: "IGNORAR" },
      { ...base, id: "especifica", ordem: 1, condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: "pacote" }] },
    ];
    const r = aplicarRegras(regras, [linha(), linha({ id: "l2", descricao: "TARIFA DOC" }), linha({ id: "l3", descricao: "PIX" })]);
    expect(r).toEqual([
      { linhaId: "l1", regraId: "especifica", acao: "TARIFA" },
      { linhaId: "l2", regraId: "geral", acao: "IGNORAR" },
    ]);
  });
});

describe("validarRegra", () => {
  const entrada = {
    nome: " Tarifas do Itaú ",
    sentido: "SAIDA",
    juncao: "TODAS",
    contaBancariaId: null,
    condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: " tarifa " }],
    acao: "TARIFA",
  };

  it("aceita e limpa", () => {
    const v = validarRegra(entrada);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.regra.nome).toBe("Tarifas do Itaú");
      expect(v.regra.condicoes).toEqual([{ campo: "DESCRICAO", operador: "CONTEM", texto: "tarifa" }]);
    }
  });

  it("recusa sem nome, sem condição, texto vazio, operador que não serve ao campo", () => {
    expect(validarRegra({ ...entrada, nome: " " }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [] }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "DESCRICAO", operador: "CONTEM", texto: "  " }] }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "DESCRICAO", operador: "MAIOR", texto: "x" }] }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "VALOR", operador: "CONTEM", centavos: 1 }] }).ok).toBe(false);
  });

  it("valor: centavos inteiros positivos; ENTRE pede o fim maior que o início", () => {
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "VALOR", operador: "IGUAL", centavos: 1290 }] }).ok).toBe(true);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "VALOR", operador: "IGUAL", centavos: 12.5 }] }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "VALOR", operador: "ENTRE", centavos: 100, centavosAte: 50 }] }).ok).toBe(false);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "VALOR", operador: "ENTRE", centavos: 100, centavosAte: 500 }] }).ok).toBe(true);
  });

  it("CNPJ/CPF precisa ter 11 ou 14 dígitos", () => {
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "CNPJ_CPF", operador: "CONTEM", texto: "123.456.789-09" }] }).ok).toBe(true);
    expect(validarRegra({ ...entrada, condicoes: [{ campo: "CNPJ_CPF", operador: "CONTEM", texto: "1234" }] }).ok).toBe(false);
  });

  it("DESPESA exige conta do plano; regra de despesa só para saída", () => {
    expect(validarRegra({ ...entrada, acao: "DESPESA" }).ok).toBe(false);
    expect(validarRegra({ ...entrada, acao: "DESPESA", despesa: { contaId: "p1", descricao: "Energia" } }).ok).toBe(true);
    expect(validarRegra({ ...entrada, sentido: "ENTRADA", acao: "DESPESA", despesa: { contaId: "p1", descricao: "Energia" } }).ok).toBe(false);
  });

  it("no máximo 5 condições", () => {
    const c = { campo: "DESCRICAO", operador: "CONTEM", texto: "x" };
    expect(validarRegra({ ...entrada, condicoes: [c, c, c, c, c, c] }).ok).toBe(false);
  });
});

describe("textoParaRegra", () => {
  it("tira o jeito de pagar do banco e os números, fica o nome de quem recebeu", () => {
    expect(textoParaRegra("PIX ENVIADO CONTABILIDADE SILVA")).toBe("CONTABILIDADE SILVA");
    expect(textoParaRegra("DEB AUTOMATICO TELEFONE VIVO")).toBe("TELEFONE VIVO");
    expect(textoParaRegra("PAG BOLETO ENERGIA 12/2026")).toBe("ENERGIA");
    expect(textoParaRegra("TED 237.1234 FULANO DE TAL LTDA")).toBe("FULANO DE TAL");
  });
  it("no máximo 3 palavras; sem nada útil, devolve vazio", () => {
    expect(textoParaRegra("TARIFA PACOTE SERVIÇOS MENSAL EMPRESA")).toBe("TARIFA PACOTE SERVIÇOS");
    expect(textoParaRegra("PIX ENVIADO 123456")).toBe("");
    expect(textoParaRegra(null)).toBe("");
  });
});
