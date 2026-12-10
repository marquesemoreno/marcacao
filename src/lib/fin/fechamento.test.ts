import { describe, expect, it } from "vitest";
import { fechaMes, mesDoAjuste, mudaDre, podeFechar, podeReabrir } from "./fechamento";

/** Fechar o mês com trava (Fatia 1): um mês por vez, em ordem, só depois que acabou; reabrir só o último. */

const base = { papel: "SOCIO", semEscritorio: false, hoje: "2027-01-12", fechados: ["2026-10", "2026-11"], pendencias: { extrato: 0, espera: 0 } };

describe("fechaMes", () => {
  it("sócio fecha; gestão só sem escritório; analista e contador não", () => {
    expect([fechaMes("SOCIO", false), fechaMes("GESTOR", true), fechaMes("GESTOR", false), fechaMes("ANALISTA", true), fechaMes("CONTADOR_LEITURA", true)]).toEqual([true, true, false, false, false]);
  });
});

describe("podeFechar", () => {
  it("fecha o mês seguinte ao último fechado, já terminado e sem pendência", () => {
    expect(podeFechar({ ...base, mes: "2026-12" })).toEqual({ ok: true });
  });
  it("o primeiro fechamento pode ser de qualquer mês já terminado", () => {
    expect(podeFechar({ ...base, fechados: [], mes: "2026-06" })).toEqual({ ok: true });
  });
  it("recusa papel sem permissão, mês inválido, mês que não acabou, já fechado e fora de ordem", () => {
    expect(podeFechar({ ...base, papel: "ANALISTA", mes: "2026-12" })).toEqual({ ok: false, erro: "Seu papel não fecha o mês: peça ao sócio do escritório." });
    expect(podeFechar({ ...base, mes: "2026-13" })).toEqual({ ok: false, erro: "Mês inválido." });
    expect(podeFechar({ ...base, mes: "2027-01" })).toEqual({ ok: false, erro: "01/2027 ainda não terminou." });
    expect(podeFechar({ ...base, mes: "2026-11" })).toEqual({ ok: false, erro: "11/2026 já está fechado." });
    expect(podeFechar({ ...base, mes: "2026-09" })).toEqual({ ok: false, erro: "09/2026 é anterior a um mês já fechado: reabra os meses depois dele primeiro." });
    expect(podeFechar({ ...base, fechados: ["2026-10"], hoje: "2027-02-01", mes: "2026-12" })).toEqual({ ok: false, erro: "Feche 11/2026 antes de 12/2026." });
  });
  it("recusa com extrato sem conciliar ou valor em Banco a identificar no mês", () => {
    expect(podeFechar({ ...base, mes: "2026-12", pendencias: { extrato: 3, espera: 0 } })).toEqual({ ok: false, erro: "Há 3 linhas do extrato de 12/2026 sem conciliar." });
    expect(podeFechar({ ...base, mes: "2026-12", pendencias: { extrato: 1, espera: 1 } })).toEqual({ ok: false, erro: "Há 1 linha do extrato de 12/2026 sem conciliar e 1 valor de 12/2026 em Banco a identificar." });
    expect(podeFechar({ ...base, mes: "2026-12", pendencias: { extrato: 0, espera: 2 } })).toEqual({ ok: false, erro: "Há 2 valores de 12/2026 em Banco a identificar." });
  });
});

describe("podeReabrir", () => {
  it("só o último mês fechado, com motivo, por quem fecha", () => {
    expect(podeReabrir({ ...base, mes: "2026-11", motivo: "Nota da Coelba chegou atrasada" })).toEqual({ ok: true });
    expect(podeReabrir({ ...base, mes: "2026-10", motivo: "Nota atrasada" })).toEqual({ ok: false, erro: "Reabra antes 11/2026: só o último mês fechado reabre." });
    expect(podeReabrir({ ...base, mes: "2026-12", motivo: "Nota atrasada" })).toEqual({ ok: false, erro: "12/2026 não está fechado." });
    expect(podeReabrir({ ...base, mes: "2026-11", motivo: "  ok " })).toEqual({ ok: false, erro: "Diga por que reabrir (pelo menos 5 letras)." });
    expect(podeReabrir({ ...base, papel: "GESTOR", mes: "2026-11", motivo: "Nota atrasada" })).toEqual({ ok: false, erro: "Seu papel não reabre o mês: peça ao sócio do escritório." });
  });
});

describe("mesDoAjuste", () => {
  it("conta que começa num mês fechado (ou depois do 1º fechado) empurra a parte fechada para o mês seguinte ao último fechado", () => {
    expect(mesDoAjuste("2026-11", ["2026-10", "2026-11"])).toBe("2026-12");
    expect(mesDoAjuste("2026-10", ["2026-11", "2026-10"])).toBe("2026-12");
    expect(mesDoAjuste("2027-01", ["2026-10", "2026-11"])).toBe("2026-12");
  });
  it("sem mês fechado, ou começando antes do 1º fechado (meses abertos), não mexe", () => {
    expect(mesDoAjuste("2026-11", [])).toBeNull();
    expect(mesDoAjuste("2026-09", ["2026-10", "2026-11"])).toBeNull();
  });
});

describe("mudaDre", () => {
  it("aprovar, cancelar aprovada e aprovar pela alçada mudam a DRE; rascunho↔aguardando, pagar e agendar não", () => {
    expect([mudaDre("AGUARDANDO_APROVACAO", "APROVADO"), mudaDre("APROVADO", "CANCELADO"), mudaDre("RASCUNHO", "APROVADO")]).toEqual([true, true, true]);
    expect([mudaDre("RASCUNHO", "AGUARDANDO_APROVACAO"), mudaDre("RASCUNHO", "CANCELADO"), mudaDre("APROVADO", "AGENDADO"), mudaDre("AGUARDANDO_APROVACAO", "REJEITADO")]).toEqual([false, false, false, false]);
  });
});
