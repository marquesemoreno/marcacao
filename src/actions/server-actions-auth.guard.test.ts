import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

/** Trava do relatório de open-source em saúde (docs/research/healthcare-oss-audit.md, Fase 1.1).
 * A auditoria do HCW@Home achou 7 rotas que aceitavam o login de uma clínica em outra porque
 * "esqueceram" o guarda de tenant. Aqui, toda função exportada de um arquivo "use server" vira
 * um endpoint público, então ela precisa:
 *  1. chamar um guarda (sessão da clínica/admin/médico, ou token de TV/paciente), direto ou por
 *     uma função auxiliar que chama; ou estar na lista PUBLIC abaixo, com o motivo;
 *  2. fora das telas do admin, nunca receber `clinicId` do navegador — a clínica vem da sessão.
 * Ação nova sem guarda quebra o CI: ou põe o guarda, ou justifica na lista. */

// Guardas: sessão (require*, getClinicSessionOrNull…) ou link com token (TV, totem, portal do paciente).
const GUARD = /\b(require[A-Z]\w*|getClinicSessionOrNull|getAffiliateSession|getServerSession|myItem|resolveFinClinic|resolveFinEntidade|resolve\w*Token\w*|resolveTvDisplay)\(/;

/** Ações públicas de propósito (sem login). Cada uma valida o que recebe por conta própria. */
const PUBLIC: Record<string, string> = {
  "account.ts:requestPasswordReset": "esqueci a senha — responde igual exista ou não o e-mail",
  "account.ts:checkResetToken": "link de troca de senha (token com hash e validade)",
  "account.ts:resetPasswordWithToken": "link de troca de senha (token com hash e validade)",
  "affiliates.ts:registerAffiliate": "cadastro público de afiliado",
  "affiliates.ts:loginAffiliateAction": "login do afiliado",
  "affiliates.ts:logoutAffiliateAction": "só apaga o cookie",
  "appointments.ts:createAppointment": "agendamento do marketplace (appointments.guard.test.ts)",
  "partner-leads.ts:submitPartnerLead": "formulário do site",
  "queue-ticket.ts:getTicketFollow": "QR da senha: token aleatório com hash, só vale no dia",
  "search.ts:searchClinicProcedures": "busca pública do marketplace",
  "search.ts:getClinicProcedureDetail": "busca pública do marketplace",
  "search.ts:getSpecialtyClinicCounts": "busca pública do marketplace",
  "search.ts:getSpecialtyStartingPrices": "busca pública do marketplace",
  "search.ts:getFeaturedClinics": "busca pública do marketplace",
  "search.ts:getAllClinics": "busca pública do marketplace",
};

/** Telas da clínica que recebem clinicId de propósito (comparam com a sessão). */
const CLINIC_ID_PARAM_OK = new Set<string>([]);

type Fn = { file: string; name: string; exported: boolean; line: number; signature: string; body: string };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

function functionsOf(file: string): Fn[] {
  const src = readFileSync(file, "utf8").replace(/^﻿/, ""); // arquivo salvo com BOM
  if (!/^["']use server["']/m.test(src)) return [];
  const lines = src.split(/\r?\n/);
  const starts: number[] = [];
  lines.forEach((l, i) => {
    if (/^(export\s+)?(async\s+)?function\s+\w+|^(export\s+)?const\s+\w+\s*=\s*(async\s*)?\(/.test(l)) starts.push(i);
  });
  return starts.map((s, k) => {
    const end = starts[k + 1] ?? lines.length;
    const name = lines[s].match(/(?:function|const)\s+(\w+)/)![1];
    // Assinatura: até o "{" do corpo (pode ocupar várias linhas).
    const head = lines.slice(s, end).join("\n");
    const signature = head.slice(0, head.search(/\)\s*(:[^{]*)?\{/) + 1);
    return { file: file.replace(/\\/g, "/"), name, exported: /^export/.test(lines[s]), line: s + 1, signature, body: head };
  });
}

const all = files("src/actions").flatMap(functionsOf);

const key = (fn: Fn) => `${fn.file.replace(/^src\/actions\//, "")}:${fn.name}`;

/** Funções com guarda (chaves arquivo:nome), por ponto fixo: chama guarda, ou chama outra
 * função com guarda — auxiliar do mesmo arquivo, ou ação exportada de qualquer arquivo. */
function guardedKeys(): Set<string> {
  const guarded = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const fn of all) {
      if (guarded.has(key(fn))) continue;
      const inner = fn.body.slice(fn.signature.length);
      const callsGuarded = all.some(
        (g) => guarded.has(key(g)) && (g.exported || g.file === fn.file) && new RegExp(`\\b${g.name}\\(`).test(inner),
      );
      if (GUARD.test(fn.body) || callsGuarded) {
        guarded.add(key(fn));
        changed = true;
      }
    }
  }
  return guarded;
}

describe("ações do servidor: guarda de clínica (Fase 1.1)", () => {
  it("achou as ações (sanidade do leitor)", () => {
    expect(all.filter((f) => f.exported).length).toBeGreaterThan(300);
  });

  it("toda ação exportada passa por um guarda ou está na lista PUBLIC", () => {
    const guarded = guardedKeys();
    const offenders = all
      .filter((fn) => fn.exported && !guarded.has(key(fn)) && !(key(fn) in PUBLIC))
      .map((fn) => `${fn.file}:${fn.line} ${fn.name}`);
    expect(offenders).toEqual([]);
  });

  it("a lista PUBLIC não tem sobra (ação que já tem guarda ou não existe mais)", () => {
    const guarded = guardedKeys();
    const exported = new Map(all.filter((f) => f.exported).map((f) => [key(f), f]));
    const stale = Object.keys(PUBLIC).filter((k) => !exported.has(k) || guarded.has(k));
    expect(stale).toEqual([]);
  });

  it("fora do admin, nenhuma ação recebe clinicId do navegador", () => {
    const offenders = all
      .filter((fn) => fn.exported && !/\/admin[^/]*\.ts$|\/fin-admin\.ts$/.test(fn.file))
      .filter((fn) => /\bclinicId\b/.test(fn.signature) && !CLINIC_ID_PARAM_OK.has(key(fn)))
      .map((fn) => `${fn.file}:${fn.line} ${fn.name}`);
    expect(offenders).toEqual([]);
  });
});
