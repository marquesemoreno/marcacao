import { describe, expect, it } from "vitest";
import { dataBloqueada, podeMexerNoBloqueio, validarBloqueio, validarLiberacao } from "./bloqueio";

const agora = new Date("2026-12-10T15:00:00Z");

describe("dataBloqueada", () => {
  it("bloqueia até a data, inclusive", () => {
    const conta = { bloqueadoAte: "2026-11-30", liberadoAte: null };
    expect(dataBloqueada("2026-11-30", conta, agora)).toBe(true);
    expect(dataBloqueada("2026-11-01", conta, agora)).toBe(true);
    expect(dataBloqueada("2026-12-01", conta, agora)).toBe(false);
  });

  it("sem bloqueio, nada bloqueado", () => {
    expect(dataBloqueada("2020-01-01", { bloqueadoAte: null, liberadoAte: null }, agora)).toBe(false);
  });

  it("liberação temporária vale até a hora marcada", () => {
    expect(dataBloqueada("2026-11-30", { bloqueadoAte: "2026-11-30", liberadoAte: new Date("2026-12-10T16:00:00Z") }, agora)).toBe(false);
    expect(dataBloqueada("2026-11-30", { bloqueadoAte: "2026-11-30", liberadoAte: new Date("2026-12-10T14:59:59Z") }, agora)).toBe(true);
  });
});

describe("podeMexerNoBloqueio", () => {
  it("bloquear: sócio, analista e o gestor sem escritório", () => {
    expect(podeMexerNoBloqueio("SOCIO", "bloquear", false)).toBe(true);
    expect(podeMexerNoBloqueio("ANALISTA", "bloquear", false)).toBe(true);
    expect(podeMexerNoBloqueio("GESTOR", "bloquear", false)).toBe(false);
    expect(podeMexerNoBloqueio("GESTOR", "bloquear", true)).toBe(true);
    expect(podeMexerNoBloqueio("PROFISSIONAL", "bloquear", true)).toBe(false);
    expect(podeMexerNoBloqueio("CONTADOR_LEITURA", "bloquear", false)).toBe(false);
  });

  it("desbloquear ou liberar: só o sócio, ou o gestor sem escritório", () => {
    expect(podeMexerNoBloqueio("SOCIO", "liberar", false)).toBe(true);
    expect(podeMexerNoBloqueio("ANALISTA", "liberar", false)).toBe(false);
    expect(podeMexerNoBloqueio("GESTOR", "liberar", true)).toBe(true);
    expect(podeMexerNoBloqueio("GESTOR", "liberar", false)).toBe(false);
  });
});

describe("validarBloqueio", () => {
  const conta = { bloqueadoAte: null, saldoInicialData: "2026-12-01" };

  it("aceita até hoje", () => {
    expect(validarBloqueio({ ate: "2026-12-09", conta, hoje: "2026-12-10" })).toEqual({ ok: true, recuo: false });
    expect(validarBloqueio({ ate: "2026-12-10", conta, hoje: "2026-12-10" }).ok).toBe(true);
  });

  it("recusa data no futuro, inválida ou antes do saldo inicial", () => {
    expect(validarBloqueio({ ate: "2026-12-11", conta, hoje: "2026-12-10" }).ok).toBe(false);
    expect(validarBloqueio({ ate: "2026-13-01", conta, hoje: "2026-12-10" }).ok).toBe(false);
    expect(validarBloqueio({ ate: "2026-11-30", conta, hoje: "2026-12-10" }).ok).toBe(false);
  });

  it("voltar o bloqueio para trás é recuo (pede quem pode liberar)", () => {
    const c = { bloqueadoAte: "2026-12-08", saldoInicialData: "2026-12-01" };
    expect(validarBloqueio({ ate: "2026-12-05", conta: c, hoje: "2026-12-10" })).toEqual({ ok: true, recuo: true });
    expect(validarBloqueio({ ate: "2026-12-09", conta: c, hoje: "2026-12-10" })).toEqual({ ok: true, recuo: false });
    expect(validarBloqueio({ ate: "2026-12-08", conta: c, hoje: "2026-12-10" }).ok).toBe(false);
  });
});

describe("validarLiberacao", () => {
  it("1 a 24 horas, com motivo", () => {
    const v = validarLiberacao({ horas: 2, motivo: " Lançar tarifa esquecida ", agora });
    expect(v).toEqual({ ok: true, ate: new Date("2026-12-10T17:00:00Z"), motivo: "Lançar tarifa esquecida" });
    expect(validarLiberacao({ horas: 0, motivo: "Lançar tarifa", agora }).ok).toBe(false);
    expect(validarLiberacao({ horas: 25, motivo: "Lançar tarifa", agora }).ok).toBe(false);
    expect(validarLiberacao({ horas: 1.5, motivo: "Lançar tarifa", agora }).ok).toBe(false);
    expect(validarLiberacao({ horas: 2, motivo: "abc", agora }).ok).toBe(false);
  });
});
