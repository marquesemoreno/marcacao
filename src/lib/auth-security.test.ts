import { describe, expect, it } from "vitest";
import {
  hashResetToken,
  newResetToken,
  passwordProblem,
  RESET_TOKEN_TTL_MS,
  resetTokenStatus,
  sessionStillValid,
  requiresTwoFactor,
} from "./auth-security";

describe("token de redefinição de senha", () => {
  it("token aleatório, guarda só o hash, vale 1 hora", () => {
    const now = new Date("2026-11-07T12:00:00Z");
    const t = newResetToken(now);
    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t.hash).toBe(hashResetToken(t.token));
    expect(t.hash).not.toContain(t.token);
    expect(t.expiresAt.getTime() - now.getTime()).toBe(RESET_TOKEN_TTL_MS);
  });

  it("status: válido, vencido, já usado, inexistente", () => {
    const now = new Date("2026-11-07T12:00:00Z");
    const later = new Date("2026-11-07T12:30:00Z");
    expect(resetTokenStatus({ expiresAt: later, usedAt: null }, now)).toBe("ok");
    expect(resetTokenStatus({ expiresAt: now, usedAt: null }, later)).toBe("expired");
    expect(resetTokenStatus({ expiresAt: later, usedAt: now }, now)).toBe("used");
    expect(resetTokenStatus(null, now)).toBe("invalid");
  });
});

describe("senha nova", () => {
  it("mínimo 8 caracteres com letra e número", () => {
    expect(passwordProblem("abc123")).toMatch(/8/);
    expect(passwordProblem("abcdefgh")).toMatch(/número/);
    expect(passwordProblem("12345678")).toMatch(/letra/);
    expect(passwordProblem("clinica2026")).toBeNull();
  });
});

describe("sessão", () => {
  it("cai se o usuário foi desativado ou a versão mudou (troca de senha / encerrar sessões)", () => {
    expect(sessionStillValid(0, { active: true, sessionVersion: 0 })).toBe(true);
    expect(sessionStillValid(0, { active: true, sessionVersion: 1 })).toBe(false);
    expect(sessionStillValid(0, { active: false, sessionVersion: 0 })).toBe(false);
    expect(sessionStillValid(0, null)).toBe(false);
    // JWT emitido antes desta mudança não tem versão: vale como 0.
    expect(sessionStillValid(undefined, { active: true, sessionVersion: 0 })).toBe(true);
  });

  it("2FA só para quem ativou", () => {
    expect(requiresTwoFactor({ totpSecret: "enc", totpEnabledAt: new Date() })).toBe(true);
    expect(requiresTwoFactor({ totpSecret: "enc", totpEnabledAt: null })).toBe(false);
    expect(requiresTwoFactor({ totpSecret: null, totpEnabledAt: null })).toBe(false);
  });
});

import { isTwoFactorEnforced, twoFactorRequiredFor, twoFactorSetupRedirect } from "./auth-security";

describe("2FA obrigatório para admin e gestão (auditoria 16/11/2026, M10)", () => {
  const off = { totpSecret: null, totpEnabledAt: null };
  const on = { totpSecret: "x", totpEnabledAt: new Date() };

  it("só vale com TWO_FACTOR_ENFORCE ligado (liga depois de avisar a equipe)", () => {
    expect(isTwoFactorEnforced(undefined)).toBe(false);
    expect(isTwoFactorEnforced("")).toBe(false);
    expect(isTwoFactorEnforced("1")).toBe(true);
    expect(isTwoFactorEnforced("true")).toBe(true);
    expect(twoFactorSetupRedirect({ role: "ADMIN", clinicRole: null, ...off }, "/admin/inbox", false)).toBeNull();
  });
  it("admin sem 2FA vai para Minha conta", () => {
    expect(twoFactorSetupRedirect({ role: "ADMIN", clinicRole: null, ...off }, "/admin/inbox", true)).toBe("/admin/conta?2fa=obrigatorio");
  });
  it("gestão sem 2FA vai para Minha conta", () => {
    expect(twoFactorSetupRedirect({ role: "CLINIC", clinicRole: "GESTAO", ...off }, "/clinic/relatorio", true)).toBe("/clinic/perfil?2fa=obrigatorio");
  });
  it("já na tela de ativar: não redireciona (senão entra em laço)", () => {
    expect(twoFactorSetupRedirect({ role: "CLINIC", clinicRole: "GESTAO", ...off }, "/clinic/perfil", true)).toBeNull();
    expect(twoFactorSetupRedirect({ role: "ADMIN", clinicRole: null, ...off }, "/admin/conta", true)).toBeNull();
  });
  it("quem já ativou, recepção, marketing e médico seguem normalmente", () => {
    expect(twoFactorSetupRedirect({ role: "CLINIC", clinicRole: "GESTAO", ...on }, "/clinic/relatorio", true)).toBeNull();
    for (const clinicRole of ["RECEPCAO", "MARKETING", "MEDICO", null]) {
      expect(twoFactorSetupRedirect({ role: "CLINIC", clinicRole, ...off }, "/clinic/inbox", true)).toBeNull();
    }
  });
  it("sem saber a página atual, não redireciona (falha aberta, nunca em laço)", () => {
    expect(twoFactorSetupRedirect({ role: "ADMIN", clinicRole: null, ...off }, null, true)).toBeNull();
  });
});

describe("2FA do BPO financeiro (S0): sempre obrigatório", () => {
  const off = { totpSecret: null, totpEnabledAt: null };
  const on = { totpSecret: "x", totpEnabledAt: new Date() };
  const bpo = { role: "BPO", clinicRole: null };

  it("BPO sem 2FA vai para Minha conta do BPO, mesmo com TWO_FACTOR_ENFORCE desligado", () => {
    expect(twoFactorSetupRedirect({ ...bpo, ...off }, "/bpo", false)).toBe("/bpo/conta?2fa=obrigatorio");
    expect(twoFactorSetupRedirect({ ...bpo, ...off }, "/bpo/abc123", true)).toBe("/bpo/conta?2fa=obrigatorio");
  });
  it("na tela de ativar não redireciona", () => {
    expect(twoFactorSetupRedirect({ ...bpo, ...off }, "/bpo/conta", false)).toBeNull();
  });
  it("BPO com 2FA ativo segue", () => {
    expect(twoFactorSetupRedirect({ ...bpo, ...on }, "/bpo", false)).toBeNull();
  });
  it("admin e gestão continuam presos ao TWO_FACTOR_ENFORCE", () => {
    expect(twoFactorSetupRedirect({ role: "ADMIN", clinicRole: null, ...off }, "/bpo", false)).toBeNull();
    expect(twoFactorSetupRedirect({ role: "CLINIC", clinicRole: "GESTAO", ...off }, "/clinic", false)).toBeNull();
  });
  it("sem saber a página atual, não redireciona", () => {
    expect(twoFactorSetupRedirect({ ...bpo, ...off }, null, false)).toBeNull();
  });
});

describe("twoFactorRequiredFor: quem a trava precisa consultar", () => {
  it("BPO sempre; os demais só com TWO_FACTOR_ENFORCE ligado", () => {
    expect(twoFactorRequiredFor("BPO", false)).toBe(true);
    expect(twoFactorRequiredFor("ADMIN", false)).toBe(false);
    expect(twoFactorRequiredFor("CLINIC", false)).toBe(false);
    expect(twoFactorRequiredFor("ADMIN", true)).toBe(true);
    expect(twoFactorRequiredFor(undefined, false)).toBe(false);
  });
});
