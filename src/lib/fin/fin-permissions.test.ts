import { describe, it, expect } from "vitest";
import { finCan, podeCadastrarGerencial, resolveFinRole, type FinAccessInput } from "./fin-permissions";

const entidade = { id: "e1", escritorioId: "sinergia", clinicId: "urolaser" };
const base: FinAccessInput = {
  entidade,
  user: { clinicId: null, clinicRole: null },
  membroEscritorio: null,
  acessoDireto: null,
};

describe("resolveFinRole", () => {
  it("membro ativo do escritório dono da entidade entra com o papel do escritório", () => {
    const papel = resolveFinRole({ ...base, membroEscritorio: { escritorioId: "sinergia", papel: "ANALISTA", ativo: true } });
    expect(papel).toBe("ANALISTA");
  });

  it("membro de outro escritório ou inativo não entra", () => {
    expect(resolveFinRole({ ...base, membroEscritorio: { escritorioId: "outro", papel: "SOCIO", ativo: true } })).toBeNull();
    expect(resolveFinRole({ ...base, membroEscritorio: { escritorioId: "sinergia", papel: "SOCIO", ativo: false } })).toBeNull();
  });

  it("acesso direto vale para gestor do cliente e profissional", () => {
    expect(resolveFinRole({ ...base, acessoDireto: "PROFISSIONAL" })).toBe("PROFISSIONAL");
  });

  it("gestão da clínica ligada vira gestor; recepção da mesma clínica não entra", () => {
    expect(resolveFinRole({ ...base, user: { clinicId: "urolaser", clinicRole: "GESTAO" } })).toBe("GESTOR");
    expect(resolveFinRole({ ...base, user: { clinicId: "urolaser", clinicRole: "RECEPCAO" } })).toBeNull();
  });

  it("gestão de outra clínica não vê o financeiro desta", () => {
    expect(resolveFinRole({ ...base, user: { clinicId: "santa-clara", clinicRole: "GESTAO" } })).toBeNull();
  });

  it("quem é do escritório e também gestor fica com o papel do escritório", () => {
    const papel = resolveFinRole({
      ...base,
      user: { clinicId: "urolaser", clinicRole: "GESTAO" },
      membroEscritorio: { escritorioId: "sinergia", papel: "SOCIO", ativo: true },
    });
    expect(papel).toBe("SOCIO");
  });
});

describe("finCan", () => {
  it("segue a matriz aprovada no plano (§3.1)", () => {
    expect(finCan("SOCIO", "fin.reabrir_mes")).toBe(true);
    expect(finCan("ANALISTA", "fin.conciliar")).toBe(true);
    expect(finCan("ANALISTA", "fin.fechar_mes")).toBe(false);
    expect(finCan("CONTADOR_LEITURA", "fin.ver")).toBe(true);
    expect(finCan("CONTADOR_LEITURA", "fin.lancar")).toBe(false);
    expect(finCan("GESTOR", "fin.aprovar_pagamento")).toBe(true);
    expect(finCan("GESTOR", "fin.lancar")).toBe(false);
    expect(finCan("PROFISSIONAL", "fin.repasse.ver_proprio")).toBe(true);
    expect(finCan("PROFISSIONAL", "fin.ver")).toBe(false);
  });

  it("sem papel, nada", () => {
    expect(finCan(null, "fin.ver")).toBe(false);
  });
});

describe("podeCadastrarGerencial (balanço e precificação)", () => {
  it("escritório lança sempre; contador só lê", () => {
    expect(podeCadastrarGerencial("SOCIO", true)).toBe(true);
    expect(podeCadastrarGerencial("ANALISTA", true)).toBe(true);
    expect(podeCadastrarGerencial("CONTADOR_LEITURA", false)).toBe(false);
  });
  it("gestão da clínica cadastra, a menos que o BPO trave", () => {
    expect(podeCadastrarGerencial("GESTOR", false)).toBe(true);
    expect(podeCadastrarGerencial("GESTOR", true)).toBe(false);
    expect(podeCadastrarGerencial("PROFISSIONAL", false)).toBe(false);
    expect(podeCadastrarGerencial(null, false)).toBe(false);
  });
});
