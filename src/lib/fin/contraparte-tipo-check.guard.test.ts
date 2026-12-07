import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FORMAS_PAGAMENTO, TIPOS_CONTRAPARTE } from "./cadastros";

/** O banco tem CHECK nas listas de fin_contrapartes: valor novo no código sem migration dá erro 500
 * ao salvar (aconteceu na 1f com SOCIO/FUNCIONARIO). Vale a última migration que define a regra. */
function ultimaRegra(nome: string, coluna: string) {
  const dir = join(process.cwd(), "prisma", "migrations");
  const re = new RegExp(`"${nome}" CHECK [(]("${coluna}" IS NULL OR )?"${coluna}" IN [(]([^)]*)[)][)]`);
  const lista = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .map((m) => readFileSync(join(dir, m, "migration.sql"), "utf8").match(re)?.[2])
    .filter(Boolean)
    .at(-1)!;
  return lista.match(/'([A-Z_]+)'/g)!.map((t) => t.slice(1, -1)).sort();
}

describe("listas de contraparte × regras do banco", () => {
  it("tipo: a lista do código é a mesma da última fin_contrapartes_tipo_check", () => {
    expect(ultimaRegra("fin_contrapartes_tipo_check", "tipo")).toEqual([...TIPOS_CONTRAPARTE].sort());
  });

  it("forma padrão: as formas do código são as da última fin_contrapartes_forma_padrao_check (2b)", () => {
    expect(ultimaRegra("fin_contrapartes_forma_padrao_check", "forma_padrao")).toEqual(Object.keys(FORMAS_PAGAMENTO).sort());
  });
});
