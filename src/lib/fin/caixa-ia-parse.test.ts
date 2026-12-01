import { describe, expect, it } from "vitest";
import { camposDaIa } from "./caixa-ia-parse";

describe("camposDaIa — o que a IA devolve vira campo conferível", () => {
  it("valor e datas no formato brasileiro", () => {
    expect(
      camposDaIa({ valor: "R$ 1.234,56", vencimento: "10/12/2026", emissao: "2026-11-30", emissorCnpj: "11.222.333/0001-81", emissorNome: " Energia SA ", numero: "123", linhaDigitavel: "0019 0500" }),
    ).toEqual({ valorCentavos: 123456, vencimento: "2026-12-10", emissao: "2026-11-30", emissorCnpj: "11.222.333/0001-81", emissorNome: "Energia SA", numero: "123", linhaDigitavel: "00190500", descricao: null });
  });
  it("valor com ponto decimal e sem centavos", () => {
    expect(camposDaIa({ valor: "150.5" }).valorCentavos).toBe(15050);
    expect(camposDaIa({ valor: "150" }).valorCentavos).toBe(15000);
    expect(camposDaIa({ valor: "1.500" }).valorCentavos).toBe(150000);
  });
  it("lixo vira null, nunca chute", () => {
    const r = camposDaIa({ valor: "ilegível", vencimento: "32/13/2026", emissao: "ontem" });
    expect(r.valorCentavos).toBeNull();
    expect(r.vencimento).toBeNull();
    expect(r.emissao).toBeNull();
  });
});
