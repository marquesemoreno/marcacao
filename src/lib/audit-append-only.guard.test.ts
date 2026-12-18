import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Registro de auditoria só recebe linha nova (LGPD): o banco recusa alterar e apagar
 * (migration 20261224090000_audit_append_only). Aqui a trava não some numa migration futura
 * e nenhum código passa a depender de mudar o registro. */
const ROOT = join(__dirname, "..", "..");
const MIGRATIONS = join(ROOT, "prisma", "migrations");
const TABLES = ["audit_logs", "patient_access_logs"];

const sql = readdirSync(MIGRATIONS)
  .sort()
  .map((dir) => join(MIGRATIONS, dir, "migration.sql"))
  .filter((file) => existsSync(file))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

describe("auditoria só de inclusão", () => {
  it.each(TABLES)("%s recusa UPDATE, DELETE e TRUNCATE", (table) => {
    expect(sql).toMatch(
      new RegExp(String.raw`CREATE TRIGGER ${table}_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON "${table}"\s+FOR EACH STATEMENT EXECUTE FUNCTION audit_append_only\(\)`),
    );
    expect(sql).not.toMatch(new RegExp(String.raw`(DROP TRIGGER[^;]*${table}_append_only|ALTER TABLE "?${table}"? DISABLE TRIGGER)`, "i"));
  });

  it("nenhum código altera ou apaga o registro", () => {
    const offenders = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /\b(auditLog|patientAccessLog)\s*\.\s*(update|delete|upsert)/.test(readFileSync(join(ROOT, "src", f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
