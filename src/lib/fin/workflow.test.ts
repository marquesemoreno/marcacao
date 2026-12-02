import { describe, it, expect } from "vitest";
import { transicao, aoEnviar, precisa2fa, ALCADA_PADRAO, acoesPossiveis } from "./workflow";

const ok = (r: ReturnType<typeof transicao>) => (r.ok ? r.destino : r.erro);

describe("transições do título a pagar", () => {
  it("caminho feliz", () => {
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "enviar_aprovacao", papel: "ANALISTA" }))).toBe("AGUARDANDO_APROVACAO");
    expect(ok(transicao({ etapa: "AGUARDANDO_APROVACAO", evento: "aprovar", papel: "GESTOR" }))).toBe("APROVADO");
    expect(ok(transicao({ etapa: "APROVADO", evento: "agendar", papel: "ANALISTA" }))).toBe("AGENDADO");
    expect(ok(transicao({ etapa: "AGENDADO", evento: "desagendar", papel: "ANALISTA" }))).toBe("APROVADO");
    expect(ok(transicao({ etapa: "AGUARDANDO_APROVACAO", evento: "rejeitar", papel: "GESTOR" }))).toBe("REJEITADO");
    expect(ok(transicao({ etapa: "REJEITADO", evento: "corrigir", papel: "ANALISTA" }))).toBe("RASCUNHO");
  });

  it("evento que não existe na etapa", () => {
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "conciliar", papel: "SOCIO" }))).toMatch(/Não dá/);
    expect(ok(transicao({ etapa: "CANCELADO", evento: "corrigir", papel: "SOCIO" }))).toMatch(/Não dá/);
  });

  it("papel recusado", () => {
    expect(ok(transicao({ etapa: "AGUARDANDO_APROVACAO", evento: "aprovar", papel: "ANALISTA" }))).toMatch(/papel/);
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "enviar_aprovacao", papel: "CONTADOR_LEITURA" }))).toMatch(/papel/);
    expect(ok(transicao({ etapa: "PAGO", evento: "estornar_pagamento", papel: "ANALISTA" }))).toMatch(/papel/);
  });

  it("aprovação por alçada só vem do sistema", () => {
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "aprovar_por_alcada", papel: "SISTEMA" }))).toBe("APROVADO");
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "aprovar_por_alcada", papel: "SOCIO" }))).toMatch(/papel/);
  });

  it("sócio só aprova se a empresa delegou", () => {
    expect(ok(transicao({ etapa: "AGUARDANDO_APROVACAO", evento: "aprovar", papel: "SOCIO" }))).toMatch(/delegou/);
    expect(ok(transicao({ etapa: "AGUARDANDO_APROVACAO", evento: "aprovar", papel: "SOCIO", ctx: { socioAprova: true } }))).toBe("APROVADO");
  });

  it("gestão sem escritório lança e cancela as próprias contas", () => {
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "cancelar", papel: "GESTOR" }))).toMatch(/papel/);
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "cancelar", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("CANCELADO");
    expect(ok(transicao({ etapa: "APROVADO", evento: "agendar", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("AGENDADO");
  });

  it("gestão sem escritório paga, estorna e concilia (B4); com escritório, não", () => {
    expect(ok(transicao({ etapa: "APROVADO", evento: "pagar", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("PAGO");
    expect(ok(transicao({ etapa: "AGENDADO", evento: "pagar", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("PAGO");
    expect(ok(transicao({ etapa: "PAGO", evento: "estornar_pagamento", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("APROVADO");
    expect(ok(transicao({ etapa: "CONCILIADO", evento: "desfazer_conciliacao", papel: "GESTOR", ctx: { semEscritorio: true } }))).toBe("PAGO");
    expect(ok(transicao({ etapa: "APROVADO", evento: "pagar", papel: "GESTOR" }))).toMatch(/papel/);
    expect(ok(transicao({ etapa: "PAGO", evento: "conciliar", papel: "GESTOR" }))).toMatch(/papel/);
  });

  it("sem escritório há uma pessoa só: quem pagou também concilia", () => {
    expect(ok(transicao({ etapa: "PAGO", evento: "conciliar", papel: "GESTOR", ctx: { semEscritorio: true, preparadoPor: "u1", userId: "u1" } }))).toBe("CONCILIADO");
  });

  it("cancelar com pagamento, conciliar pelo preparador, mês fechado", () => {
    expect(ok(transicao({ etapa: "APROVADO", evento: "cancelar", papel: "ANALISTA", ctx: { temBaixa: true } }))).toMatch(/estorne/);
    expect(ok(transicao({ etapa: "PAGO", evento: "conciliar", papel: "ANALISTA", ctx: { preparadoPor: "u1", userId: "u1" } }))).toMatch(/outra pessoa/);
    expect(ok(transicao({ etapa: "PAGO", evento: "conciliar", papel: "ANALISTA", ctx: { preparadoPor: "u1", userId: "u2" } }))).toBe("CONCILIADO");
    expect(ok(transicao({ etapa: "RASCUNHO", evento: "cancelar", papel: "SOCIO", ctx: { mesFechado: true } }))).toMatch(/fechado/);
  });

  it("ações que a tela oferece", () => {
    expect(acoesPossiveis("RASCUNHO", "ANALISTA")).toEqual(["enviar_aprovacao", "cancelar"]);
    expect(acoesPossiveis("AGUARDANDO_APROVACAO", "GESTOR")).toEqual(["aprovar", "rejeitar"]);
    expect(acoesPossiveis("AGUARDANDO_APROVACAO", "ANALISTA")).toEqual(["cancelar"]);
  });

  it("gestão sem escritório tem o botão em rascunho (o envio já aprova — aoEnviar); com escritório, não", () => {
    expect(acoesPossiveis("RASCUNHO", "GESTOR", { semEscritorio: true })).toEqual(["enviar_aprovacao", "cancelar"]);
    expect(acoesPossiveis("RASCUNHO", "GESTOR", { semEscritorio: false })).toEqual([]);
  });
});

describe("alçada ao enviar", () => {
  const alcada = { ...ALCADA_PADRAO, aprovaSozinhoAteCentavos: 50000 };

  it("padrão: tudo passa pelo gestor", () => {
    expect(aoEnviar({ valorCentavos: 100, alcada: ALCADA_PADRAO, contraparteConhecida: true, papel: "ANALISTA" })).toEqual({ evento: "enviar_aprovacao", papel: "ANALISTA" });
  });

  it("até a alçada e com contraparte conhecida: o sistema aprova", () => {
    expect(aoEnviar({ valorCentavos: 50000, alcada, contraparteConhecida: true, papel: "ANALISTA" })).toEqual({ evento: "aprovar_por_alcada", papel: "SISTEMA", regra: "ALCADA" });
    expect(aoEnviar({ valorCentavos: 50001, alcada, contraparteConhecida: true, papel: "ANALISTA" }).evento).toBe("enviar_aprovacao");
    expect(aoEnviar({ valorCentavos: 100, alcada, contraparteConhecida: false, papel: "ANALISTA" }).evento).toBe("enviar_aprovacao");
    expect(aoEnviar({ valorCentavos: 100, alcada: { ...alcada, soContraparteConhecida: false }, contraparteConhecida: false, papel: "ANALISTA" }).evento).toBe("aprovar_por_alcada");
  });

  it("quem pode aprovar e lança já aprova (gestão da clínica, sócio com delegação)", () => {
    expect(aoEnviar({ valorCentavos: 999999, alcada: ALCADA_PADRAO, contraparteConhecida: false, papel: "GESTOR" })).toEqual({ evento: "aprovar", papel: "GESTOR", regra: "GESTOR" });
    expect(aoEnviar({ valorCentavos: 999999, alcada: { ...ALCADA_PADRAO, socioAprova: true }, contraparteConhecida: false, papel: "SOCIO" })).toEqual({ evento: "aprovar", papel: "SOCIO", regra: "SOCIO_DELEGADO" });
  });

  it("2FA acima do limite", () => {
    expect(precisa2fa(1000000, ALCADA_PADRAO)).toBe(false);
    expect(precisa2fa(1000001, ALCADA_PADRAO)).toBe(true);
  });
});
