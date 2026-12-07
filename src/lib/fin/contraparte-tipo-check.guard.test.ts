import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TIPOS_CONTRAPARTE } from "./cadastros";

/** O banco tem CHECK em fin_contrapartes.tipo: tipo novo no código sem migration dá erro 500 ao
 * salvar (aconteceu na 1f com SOCIO/FUNCIONARIO). Vale a última migration que define a regra. */
describe("tipos de contraparte × regra do banco", () => {
  it("a lista do código é a mesma da última fin_contrapartes_tipo_check", () => {
    const dir = join(process.cwd(), "prisma", "migrations");
    const regra = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .map((m) => readFileSync(join(dir, m, "migration.sql"), "utf8").match(/"fin_contrapartes_tipo_check" CHECK \("tipo" IN \(([^)]*)\)\)/)?.[1])
      .filter(Boolean)
      .at(-1)!;
    expect(regra.match(/'([A-Z_]+)'/g)!.map((t) => t.slice(1, -1)).sort()).toEqual([...TIPOS_CONTRAPARTE].sort());
  });
});
