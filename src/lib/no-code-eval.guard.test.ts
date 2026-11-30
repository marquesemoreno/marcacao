import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

/** Trava do relatório de open-source em saúde (docs/research/healthcare-oss-audit.md, Fase 1.3).
 * Lição E-11 do HCW@Home: modelo de mensagem num motor de template sem sandbox (Jinja) deixava
 * qualquer editor de modelo executar código no servidor. No Conecta, variáveis de resposta
 * rápida, campanha e automação são só troca de texto ({{nome}} → valor, canned-variables.ts e
 * broadcast-csv.ts). Esta trava impede trocar isso por algo que execute expressão. */
const FORBIDDEN_CODE = /\bnew Function\(|(?<![.\w])eval\(|from ["'](node:)?vm["']|require\(["'](node:)?vm["']\)/;
const FORBIDDEN_DEPS = ["handlebars", "mustache", "ejs", "nunjucks", "liquidjs", "pug", "lodash.template", "vm2", "dot", "underscore"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("modelos de mensagem não executam código (Fase 1.3)", () => {
  it("nenhum eval / new Function / vm no código", () => {
    const offenders: string[] = [];
    for (const file of [...files("src"), ...files("scripts")]) {
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, n) => {
          if (FORBIDDEN_CODE.test(line)) offenders.push(`${file}:${n + 1}  ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it("nenhum motor de template que avalia expressão nas dependências", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as Record<string, Record<string, string> | undefined>;
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(deps.filter((d) => FORBIDDEN_DEPS.includes(d))).toEqual([]);
  });
});
