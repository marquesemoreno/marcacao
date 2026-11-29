import { describe, it, expect } from "vitest";
import { accountBalance, buildReversal, buildTransfer, type Movement } from "./balance";

const mov = (over: Partial<Movement>): Movement => ({
  id: "m1",
  contaId: "itau",
  direcao: "ENTRADA",
  valorCentavos: 10000,
  dataCaixa: "2026-11-10",
  estornoDeId: null,
  ...over,
});

describe("accountBalance", () => {
  it("é o saldo inicial mais entradas menos saídas", () => {
    const movimentos = [
      mov({ id: "a", direcao: "ENTRADA", valorCentavos: 50000 }),
      mov({ id: "b", direcao: "SAIDA", valorCentavos: 12050 }),
    ];
    expect(accountBalance(100000, movimentos)).toBe(137950);
  });

  it("um estorno anula o movimento original", () => {
    const original = mov({ id: "a", direcao: "SAIDA", valorCentavos: 30000 });
    const estorno = { ...buildReversal(original, [original], "2026-11-12"), id: "b" };
    expect(accountBalance(100000, [original, estorno])).toBe(100000);
  });

  it("até uma data, ignora o que entrou depois", () => {
    const movimentos = [
      mov({ id: "a", valorCentavos: 1000, dataCaixa: "2026-11-01" }),
      mov({ id: "b", valorCentavos: 2000, dataCaixa: "2026-11-30" }),
    ];
    expect(accountBalance(0, movimentos, "2026-11-15")).toBe(1000);
  });
});

describe("buildReversal", () => {
  it("cria o movimento oposto, mesmo valor e mesma conta, apontando o original", () => {
    const original = mov({ id: "a", direcao: "ENTRADA", valorCentavos: 4500 });
    expect(buildReversal(original, [original], "2026-11-12")).toEqual({
      contaId: "itau",
      direcao: "SAIDA",
      valorCentavos: 4500,
      dataCaixa: "2026-11-12",
      estornoDeId: "a",
    });
  });

  it("não estorna duas vezes nem estorna um estorno", () => {
    const original = mov({ id: "a" });
    const estorno = mov({ id: "b", direcao: "SAIDA", estornoDeId: "a" });
    expect(() => buildReversal(original, [original, estorno], "2026-11-12")).toThrow(/já foi estornado/i);
    expect(() => buildReversal(estorno, [original, estorno], "2026-11-12")).toThrow(/estorno/i);
  });
});

describe("buildTransfer", () => {
  it("sai de uma conta e entra na outra, sem mudar o total das duas", () => {
    const [saida, entrada] = buildTransfer("itau", "caixa", 20000, "2026-11-12");
    expect(saida).toMatchObject({ contaId: "itau", direcao: "SAIDA", valorCentavos: 20000 });
    expect(entrada).toMatchObject({ contaId: "caixa", direcao: "ENTRADA", valorCentavos: 20000 });
  });

  it("recusa transferir para a mesma conta ou valor não positivo", () => {
    expect(() => buildTransfer("itau", "itau", 100, "2026-11-12")).toThrow();
    expect(() => buildTransfer("itau", "caixa", 0, "2026-11-12")).toThrow();
  });
});
