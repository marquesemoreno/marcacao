import { describe, it, expect } from "vitest";
import {
  validarCnpj,
  lerDocumento,
  lerRegime,
  arvoreCentros,
  erroCentro,
  somarArvore,
  erroContaBancaria,
  extrasDaConta,
  papeisDoPlano,
  padraoDoContato,
  ROTULO_TIPO_CONTRAPARTE,
  TIPOS_CONTRAPARTE,
  type Centro,
} from "./cadastros";

describe("documentos", () => {
  it("CNPJ numérico e alfanumérico (Receita, a partir de jul/2026)", () => {
    expect(validarCnpj("11.222.333/0001-81")).toBe(true);
    expect(validarCnpj("11222333000182")).toBe(false);
    expect(validarCnpj("00000000000000")).toBe(false);
    expect(validarCnpj("12.ABC.345/01DE-35")).toBe(true); // exemplo oficial da Receita
    expect(validarCnpj("12ABC34501DE36")).toBe(false);
  });

  it("lê CPF ou CNPJ e recusa o resto", () => {
    expect(lerDocumento("111.444.777-35")).toEqual({ tipo: "CPF", valor: "11144477735" });
    expect(lerDocumento("11.222.333/0001-81")).toEqual({ tipo: "CNPJ", valor: "11222333000181" });
    expect(lerDocumento("12.abc.345/01de-35")).toEqual({ tipo: "CNPJ", valor: "12ABC34501DE35" });
    expect(lerDocumento("123")).toBeNull();
    expect(lerDocumento("111.444.777-36")).toBeNull();
  });
});

const c = (id: string, paiId: string | null, nome: string, tipo: Centro["tipo"] = "SETOR", entidadeId = "e1"): Centro => ({ id, paiId, nome, tipo, entidadeId, ativo: true });
const centros: Centro[] = [
  c("emp", null, "Clínica", "EMPRESA"),
  c("f1", "emp", "Filial Centro", "FILIAL"),
  c("f2", "emp", "Filial Sul", "FILIAL"),
  c("s1", "f1", "Recepção"),
  c("s2", "f1", "Exames"),
  c("s3", "f2", "Recepção"),
];

describe("centros de custo em árvore", () => {
  it("monta a árvore em ordem, com profundidade e caminho", () => {
    const a = arvoreCentros(centros);
    expect(a.map((n) => `${"-".repeat(n.nivel)}${n.nome}`)).toEqual(["Clínica", "-Filial Centro", "--Exames", "--Recepção", "-Filial Sul", "--Recepção"]);
    expect(a.find((n) => n.id === "s3")!.caminho).toBe("Clínica › Filial Sul › Recepção");
  });

  it("nome repete em pais diferentes, não sob o mesmo pai", () => {
    expect(erroCentro({ paiId: "f2", nome: "Exames", tipo: "SETOR", entidadeId: "e1" }, centros)).toBeNull();
    expect(erroCentro({ paiId: "f1", nome: " exames ", tipo: "SETOR", entidadeId: "e1" }, centros)).toMatch(/já existe/i);
    expect(erroCentro({ id: "s2", paiId: "f1", nome: "Exames", tipo: "SETOR", entidadeId: "e1" }, centros)).toBeNull(); // ele mesmo
  });

  it("não fica dentro dele mesmo nem de outra empresa", () => {
    expect(erroCentro({ id: "f1", paiId: "s1", nome: "Filial Centro", tipo: "FILIAL", entidadeId: "e1" }, centros)).toMatch(/dentro dele mesmo/);
    expect(erroCentro({ id: "f1", paiId: "f1", nome: "Filial Centro", tipo: "FILIAL", entidadeId: "e1" }, centros)).toMatch(/dentro dele mesmo/);
    expect(erroCentro({ paiId: "x", nome: "Novo", tipo: "SETOR", entidadeId: "e1" }, [...centros, c("x", null, "Outra", "EMPRESA", "e2")])).toMatch(/outra empresa/);
    expect(erroCentro({ paiId: "nao-existe", nome: "Novo", tipo: "SETOR", entidadeId: "e1" }, centros)).toMatch(/não encontrado/);
  });

  it("campos obrigatórios", () => {
    expect(erroCentro({ paiId: null, nome: "  ", tipo: "SETOR", entidadeId: "e1" }, centros)).toMatch(/nome/i);
    expect(erroCentro({ paiId: null, nome: "X", tipo: "QUALQUER" as Centro["tipo"], entidadeId: "e1" }, centros)).toMatch(/tipo/i);
  });

  it("o total da filial soma os setores (DRE da filial)", () => {
    const t = somarArvore(centros, { s1: 1000, s2: 2500, s3: 700, f1: 100 });
    expect(t.f1).toBe(3600); // lançado na própria filial + setores
    expect(t.f2).toBe(700);
    expect(t.emp).toBe(4300);
    expect(t.s1).toBe(1000);
  });
});

describe("contas bancárias", () => {
  const ok = { tipo: "CORRENTE", apelido: "Itaú PJ", bancoCodigo: "341", agencia: "1234", conta: "56789-0", saldoInicialCentavos: 0, saldoInicialData: "2026-12-01" };
  it("aceita conta completa e caixa físico sem banco", () => {
    expect(erroContaBancaria(ok)).toBeNull();
    expect(erroContaBancaria({ ...ok, tipo: "CAIXA_FISICO", bancoCodigo: null, agencia: null, conta: null })).toBeNull();
  });
  it("recusa o que falta", () => {
    expect(erroContaBancaria({ ...ok, apelido: " " })).toMatch(/apelido/i);
    expect(erroContaBancaria({ ...ok, tipo: "X" })).toMatch(/tipo/i);
    expect(erroContaBancaria({ ...ok, bancoCodigo: "34" })).toMatch(/banco/i);
    expect(erroContaBancaria({ ...ok, saldoInicialData: "01/12/2026" })).toMatch(/data/i);
    expect(erroContaBancaria({ ...ok, saldoInicialCentavos: 1.5 })).toMatch(/saldo/i);
  });
});

describe("papéis do sistema no plano", () => {
  it("lista cada papel com a conta que o tem, ou sem conta", () => {
    const r = papeisDoPlano([
      { codigo: "2.1", nome: "Impostos sobre a receita", papelSistema: "IMPOSTO_SOBRE_RECEITA" },
      { codigo: "6", nome: "IR e CSLL", papelSistema: "IMPOSTO_SOBRE_LUCRO" },
      { codigo: "1.1", nome: "Consultas", papelSistema: null },
    ]);
    expect(r.find((p) => p.papel === "IMPOSTO_SOBRE_RECEITA")!.conta).toEqual({ codigo: "2.1", nome: "Impostos sobre a receita" });
    expect(r.find((p) => p.papel === "RETENCAO_ISS")!.conta).toBeNull();
    expect(r).toHaveLength(16);
  });
});

describe("lerRegime", () => {
  it("aceita os regimes conhecidos e vazio (= não informado)", () => {
    expect(lerRegime("PRESUMIDO")).toEqual({ ok: true, regime: "PRESUMIDO" });
    expect(lerRegime("PF_CARNE_LEAO")).toEqual({ ok: true, regime: "PF_CARNE_LEAO" });
    expect(lerRegime("")).toEqual({ ok: true, regime: null });
    expect(lerRegime(null)).toEqual({ ok: true, regime: null });
  });
  it("recusa qualquer outro valor", () => {
    expect(lerRegime("presumido").ok).toBe(false);
    expect(lerRegime("LUCRO_REAL").ok).toBe(false);
    expect(lerRegime(42).ok).toBe(false);
  });
});

describe("extrasDaConta: cheque especial e cartão (1e)", () => {
  const vazio = { limiteCentavos: null, taxaBp: null, fechamentoDia: null, vencimentoDia: null, contaPagamentoId: null };
  const cartao = { ...vazio, fechamentoDia: 5, vencimentoDia: 15, contaPagamentoId: "itau" };

  it("conta corrente: limite e taxa opcionais; os campos de cartão são apagados", () => {
    expect(extrasDaConta("CORRENTE", { ...cartao, limiteCentavos: 500_000, taxaBp: 790 })).toEqual({
      ok: true,
      dados: { chequeEspecialLimiteCentavos: 500_000, chequeEspecialTaxaBp: 790, cartaoFechamentoDia: null, cartaoVencimentoDia: null, cartaoContaPagamentoId: null },
    });
    expect(extrasDaConta("CORRENTE", vazio)).toMatchObject({ ok: true, dados: { chequeEspecialLimiteCentavos: null, chequeEspecialTaxaBp: null } });
  });

  it("cheque especial: taxa até 8% ao mês, só com limite; limite inteiro e não negativo", () => {
    expect(extrasDaConta("CORRENTE", { ...vazio, limiteCentavos: 100_000, taxaBp: 800 })).toMatchObject({ ok: true });
    expect(extrasDaConta("CORRENTE", { ...vazio, limiteCentavos: 100_000, taxaBp: 801 })).toEqual({ ok: false, erro: "Taxa do cheque especial entre 0% e 8% ao mês (teto do Banco Central)." });
    expect(extrasDaConta("CORRENTE", { ...vazio, taxaBp: 500 })).toEqual({ ok: false, erro: "Informe o limite do cheque especial antes da taxa." });
    expect(extrasDaConta("CORRENTE", { ...vazio, limiteCentavos: -1 })).toMatchObject({ ok: false, erro: expect.stringMatching(/limite/i) });
    expect(extrasDaConta("CORRENTE", { ...vazio, limiteCentavos: 10.5 })).toMatchObject({ ok: false });
  });

  it("outro tipo perde o cheque especial (poupança nunca fica com limite)", () => {
    expect(extrasDaConta("POUPANCA", { ...vazio, limiteCentavos: 500_000, taxaBp: 790 })).toEqual({
      ok: true,
      dados: { chequeEspecialLimiteCentavos: null, chequeEspecialTaxaBp: null, cartaoFechamentoDia: null, cartaoVencimentoDia: null, cartaoContaPagamentoId: null },
    });
  });

  it("cartão: fechamento e vencimento de 1 a 28, diferentes, e a conta que paga; cheque especial apagado", () => {
    expect(extrasDaConta("CARTAO_CREDITO", { ...cartao, limiteCentavos: 1 })).toEqual({
      ok: true,
      dados: { chequeEspecialLimiteCentavos: null, chequeEspecialTaxaBp: null, cartaoFechamentoDia: 5, cartaoVencimentoDia: 15, cartaoContaPagamentoId: "itau" },
    });
    expect(extrasDaConta("CARTAO_CREDITO", { ...cartao, fechamentoDia: 29 })).toEqual({ ok: false, erro: "Dia de fechamento e de vencimento do cartão de 1 a 28." });
    expect(extrasDaConta("CARTAO_CREDITO", { ...cartao, vencimentoDia: null })).toMatchObject({ ok: false, erro: expect.stringMatching(/1 a 28/) });
    expect(extrasDaConta("CARTAO_CREDITO", { ...cartao, vencimentoDia: 5 })).toEqual({ ok: false, erro: "Fechamento e vencimento do cartão em dias diferentes." });
    expect(extrasDaConta("CARTAO_CREDITO", { ...cartao, contaPagamentoId: null })).toEqual({ ok: false, erro: "Escolha a conta que paga a fatura do cartão." });
  });
});

describe("contatos: sócio, funcionário e padrões (1f)", () => {
  it("sócio e funcionário são tipos com rótulo", () => {
    expect(TIPOS_CONTRAPARTE).toEqual(expect.arrayContaining(["SOCIO", "FUNCIONARIO"]));
    expect([ROTULO_TIPO_CONTRAPARTE.SOCIO, ROTULO_TIPO_CONTRAPARTE.FUNCIONARIO]).toEqual(["Sócio", "Funcionário"]);
  });

  const contas = new Set(["c1"]);
  const centros = new Set(["k1"]);
  it("padrão com conta e centro ativos vale inteiro; sem padrão, nada", () => {
    expect(padraoDoContato({ contaPadraoId: "c1", centroPadraoId: "k1" }, contas, centros)).toEqual({ contaId: "c1", centroId: "k1", quebrado: false });
    expect(padraoDoContato({ contaPadraoId: "c1", centroPadraoId: null }, contas, centros)).toEqual({ contaId: "c1", centroId: null, quebrado: false });
    expect(padraoDoContato({ contaPadraoId: null, centroPadraoId: null }, contas, centros)).toEqual({ contaId: null, centroId: null, quebrado: false });
  });

  it("conta ou centro desativado: quebrado e nada é aplicado (nem a parte que ainda vale)", () => {
    expect(padraoDoContato({ contaPadraoId: "c9", centroPadraoId: "k1" }, contas, centros)).toEqual({ contaId: null, centroId: null, quebrado: true });
    expect(padraoDoContato({ contaPadraoId: "c1", centroPadraoId: "k9" }, contas, centros)).toEqual({ contaId: null, centroId: null, quebrado: true });
  });
});
