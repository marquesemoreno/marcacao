import { describe, expect, it } from "vitest";
import { codigoPix, lerChavePix, pixDaConta, recebedorPix } from "./pix";

describe("codigoPix (BR Code do Banco Central)", () => {
  it("bate com o exemplo do manual do BACEN, inclusive o CRC", () => {
    expect(codigoPix({ chave: "123e4567-e12b-12d1-a456-426655440000", nome: "Fulano de Tal", cidade: "BRASILIA", centavos: null, txid: "***" })).toBe(
      "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D"
    );
  });

  it("leva o valor exato em reais, sem ponto flutuante", () => {
    const valor = (centavos: number) => /530398654(\d\d)([\d.]+?)5802BR/.exec(codigoPix({ chave: "a@b.com", nome: "X", cidade: "Y", centavos, txid: "T1" }))?.slice(1);
    expect(valor(1)).toEqual(["04", "0.01"]);
    expect(valor(150_000)).toEqual(["07", "1500.00"]);
    expect(valor(12_345_678_905)).toEqual(["12", "123456789.05"]);
  });

  it("tira acento, corta nome em 25 e cidade em 15, e o txid fica só com letra e número", () => {
    const c = codigoPix({ chave: "a@b.com", nome: "Clínica São José da Conceição Ltda", cidade: "Vitória da Conquista", centavos: 100, txid: "cm-4_x9" });
    expect(c).toContain("5925Clinica Sao Jose da Conce");
    expect(c).toContain("6015Vitoria da Conq");
    expect(c).toContain("62090505cm4x9");
    expect(c).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe("lerChavePix", () => {
  const ok = (chave: string) => ({ ok: true, chave });
  it("aceita CNPJ, celular, e-mail e chave aleatória, no formato que o banco espera", () => {
    expect(lerChavePix("11.222.333/0001-81")).toEqual(ok("11222333000181"));
    expect(lerChavePix("(71) 99999-1234")).toEqual(ok("+5571999991234"));
    expect(lerChavePix("+55 71 99999-1234")).toEqual(ok("+5571999991234"));
    expect(lerChavePix("71999991234")).toEqual(ok("+5571999991234"));
    expect(lerChavePix(" Financeiro@Clinica.com ")).toEqual(ok("financeiro@clinica.com"));
    expect(lerChavePix("123E4567-E89B-12D3-A456-426614174000")).toEqual(ok("123e4567-e89b-12d3-a456-426614174000"));
  });
  it("recusa CPF, com ou sem máscara", () => {
    for (const cpf of ["529.982.247-25", "52998224725"]) expect(lerChavePix(cpf)).toMatchObject({ ok: false, error: expect.stringContaining("CPF") });
  });
  it("número que serve como CPF e como celular: só vale escrito como telefone", () => {
    expect(lerChavePix("11900000083")).toMatchObject({ ok: false, error: expect.stringContaining("(DDD)") });
    expect(lerChavePix("(11) 90000-0083")).toEqual(ok("+5511900000083"));
  });
  it("recusa o que não é chave", () => {
    for (const ruim of ["", "abc", "11222333000180", "7133331234", "a@b", "a b@c.com", `${"a".repeat(80)}@x.com`]) expect(lerChavePix(ruim).ok).toBe(false);
  });
});

it("recebedorPix usa o nome da empresa quando não há outro, e null sem chave", () => {
  const e = { pixChave: "a@b.com", pixNome: null, nome: "Filial Sul", clinic: null };
  expect(recebedorPix(e)).toEqual({ chave: "a@b.com", nome: "Filial Sul", cidade: "" });
  expect(recebedorPix({ ...e, pixNome: "Vida Ltda", clinic: { city: "Salvador" } })).toEqual({ chave: "a@b.com", nome: "Vida Ltda", cidade: "Salvador" });
  expect(recebedorPix({ ...e, pixChave: null })).toBeNull();
});

describe("pixDaConta", () => {
  const base = { etapa: "APROVADO", faltaCentavos: 1000, tituloId: "cm4abc", recebedor: { chave: "financeiro@clinica.com", nome: "Clinica Vida", cidade: "" } };
  it("conta em aberto: código com o que falta; sem cidade, BRASIL", () => {
    expect(pixDaConta(base)).toContain("540510.005802BR5912Clinica Vida6006BRASIL");
  });
  it("sem chave, quitada ou cancelada: sem Pix", () => {
    expect(pixDaConta({ ...base, recebedor: null })).toBeNull();
    expect(pixDaConta({ ...base, faltaCentavos: 0 })).toBeNull();
    expect(pixDaConta({ ...base, etapa: "CANCELADO" })).toBeNull();
  });
});
