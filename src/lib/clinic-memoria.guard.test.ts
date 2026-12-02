import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Trava da base interna (decisões, processos, contratos): ela só pode ir para o Copiloto da
 * Recepção, que fala com a equipe. Nunca para o atendente nem para as sugestões de resposta ao
 * paciente — um contrato com convênio ou uma decisão interna não pode vazar numa resposta. */
const SRC = join(__dirname, "..");
const PODEM = new Set(["lib/clinic-memoria.ts", "lib/clinic-memoria-server.ts", "actions/clinic-memoria.ts", "actions/copilot.ts", "components/clinic/memoria-interna.tsx", "app/(clinic)/clinic/ia/page.tsx"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

describe("base interna da clínica", () => {
  it("só o Copiloto da Recepção (e a própria tela) leem a base interna", () => {
    const fora: string[] = [];
    for (const file of walk(SRC)) {
      const rel = relative(SRC, file).split(sep).join("/");
      if (PODEM.has(rel)) continue;
      const code = readFileSync(file, "utf8");
      if (/clinic-memoria|clinicMemoria\b/.test(code)) fora.push(rel);
    }
    expect(fora).toEqual([]);
  });
});
