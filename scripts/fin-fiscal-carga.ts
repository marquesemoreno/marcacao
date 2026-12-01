/** Carrega as tabelas oficiais da reforma tributária (CBS/IBS) em fin_fiscal_*.
 *
 * Fonte: github.com/ReceitaFederal/calculadora-rtc-regime-regular (licença MIT). A Receita
 * publica a base como scripts SQLite do flyway (pasta flyway/sql). O script:
 *  1. clona o repositório (ou usa --repo <pasta> de um clone que você já tem);
 *  2. roda os scripts num SQLite em memória (node:sqlite — precisa Node 22.13+);
 *  3. converte e confere o gabarito (src/lib/fin/fiscal-tabelas.ts: saúde 200029 = 60% etc.);
 *  4. com --confirmar, troca TODO o conteúdo das tabelas numa transação só e grava a versão.
 *
 * Sem --confirmar só MOSTRA o que faria. Nada é gravado. Pode rodar de novo a cada versão
 * nova da Receita (ela publica a cada poucas semanas).
 *
 * Uso:
 *   npx tsx scripts/fin-fiscal-carga.ts
 *   npx tsx scripts/fin-fiscal-carga.ts --confirmar
 *   npx tsx scripts/fin-fiscal-carga.ts --repo C:\caminho\calculadora-rtc-regime-regular
 *
 * Precisa da migration 20261201090000_fin_fiscal_tabelas aplicada.
 * Quando a fase F2 ligar fichas fiscais às NBS, trocar o "apaga e grava" por upsert. */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  conferirTabelas,
  converterTabelasRfb,
  ordenarScriptsFlyway,
  prepararSqlFlyway,
  type TabelasFiscais,
  type TabelasRfbBrutas,
} from "../src/lib/fin/fiscal-tabelas";

const REPO = "https://github.com/ReceitaFederal/calculadora-rtc-regime-regular";
const args = process.argv.slice(2);
const confirmar = args.includes("--confirmar");
const repoArg = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : null;

type Sqlite = { exec(sql: string): void; prepare(sql: string): { all(): unknown[] } };

async function lerBase(pasta: string): Promise<TabelasRfbBrutas> {
  // node:sqlite ainda não tem tipos no @types/node 20 do projeto.
  const { DatabaseSync } = (await import("node:" + "sqlite")) as { DatabaseSync: new (p: string) => Sqlite };
  const db = new DatabaseSync(":memory:");
  const sql = join(pasta, "flyway", "sql");
  const rodar = (arquivo: string) => db.exec(prepararSqlFlyway(readFileSync(arquivo, "utf8")));

  db.exec("PRAGMA foreign_keys = OFF;");
  const base = readdirSync(join(sql, "criacao")).filter((f) => /^B\d+__.*\.sql$/.test(f));
  if (base.length !== 1) throw new Error(`Esperava 1 script base (B…) em ${sql}/criacao, achei ${base.length}.`);
  rodar(join(sql, "criacao", base[0]));
  for (const v of ordenarScriptsFlyway(readdirSync(join(sql, "manutencao")))) rodar(join(sql, "manutencao", v));
  rodar(join(sql, "criacao", "afterMigrate.sql"));

  const ler = <T>(q: string) => db.prepare(q).all() as T[];
  return {
    versoes: ler("SELECT VRBD_ID, VRBD_DATA, VRBD_DESCRICAO, VRBD_VERSAO_BASE_DADO FROM VERSAO_BASE_DADO"),
    tributos: ler("SELECT TBTO_ID, TBTO_SIGLA FROM TRIBUTO"),
    situacoes: ler("SELECT SITR_ID, SITR_CD FROM SITUACAO_TRIBUTARIA"),
    nbs: ler("SELECT NBS_CD, NBS_DESCRICAO, NBS_LC_116, NBS_INICIO_VIGENCIA, NBS_FIM_VIGENCIA FROM NBS ORDER BY NBS_CD"),
    classificacoes: ler(
      "SELECT CLTR_ID, CLTR_CD, CLTR_DESCRICAO, CLTR_SITR_ID, CLTR_TIPO_ALIQUOTA, CLTR_NOMENCLATURA, CLTR_INICIO_VIGENCIA, CLTR_FIM_VIGENCIA FROM CLASSIFICACAO_TRIBUTARIA",
    ),
    reducoes: ler("SELECT PERE_CLTR_ID, PERE_TBTO_ID, PERE_VALOR, PERE_INICIO_VIGENCIA, PERE_FIM_VIGENCIA FROM PERCENTUAL_REDUCAO ORDER BY PERE_ID"),
    aliquotasRef: ler("SELECT ALRE_TBTO_ID, ALRE_VALOR, ALRE_INICIO_VIGENCIA, ALRE_FIM_VIGENCIA FROM ALIQUOTA_REFERENCIA ORDER BY ALRE_ID"),
    classifNbs: ler(
      "SELECT CNIL_NBS_CD, CNIL_LSLC_CD, CNIL_CLTR_ID, CNIL_IOIC_ID, CNIL_INICIO_VIGENCIA, CNIL_FIM_VIGENCIA FROM CLASSIF_NBS_INDOP_LC ORDER BY CNIL_NBS_CD, CNIL_LSLC_CD, CNIL_INICIO_VIGENCIA, CNIL_ID",
    ),
  };
}

const data = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dataOu = (d: string | null) => (d ? data(d) : null);

async function gravar(prisma: PrismaClient, t: TabelasFiscais) {
  await prisma.$transaction(
    async (tx) => {
      // Ordem por causa das chaves estrangeiras.
      await tx.finFiscalNbsClassificacao.deleteMany();
      await tx.finFiscalReducao.deleteMany();
      await tx.finFiscalAliquotaRef.deleteMany();
      await tx.finFiscalCClassTrib.deleteMany();
      await tx.finFiscalNbs.deleteMany();

      await tx.finFiscalNbs.createMany({
        data: t.nbs.map((n) => ({ codigo: n.codigo, descricao: n.descricao, itemLc116: n.itemLc116, inicio: data(n.inicio), fim: dataOu(n.fim) })),
      });
      await tx.finFiscalCClassTrib.createMany({
        data: t.cclasstrib.map((c) => ({
          codigo: c.codigo,
          inicio: data(c.inicio),
          fim: dataOu(c.fim),
          cst: c.cst,
          descricao: c.descricao,
          tipoAliquota: c.tipoAliquota,
          nomenclatura: c.nomenclatura,
        })),
      });
      await tx.finFiscalReducao.createMany({
        data: t.reducoes.map((r) => ({
          cclasstrib: r.cclasstrib,
          cclasstribInicio: data(r.cclasstribInicio),
          tributo: r.tributo,
          percentual: r.percentual,
          inicio: data(r.inicio),
          fim: dataOu(r.fim),
        })),
      });
      await tx.finFiscalNbsClassificacao.createMany({
        data: t.nbsClassificacao.map((c) => ({ nbs: c.nbs, itemLc116: c.itemLc116, cclasstrib: c.cclasstrib, inicio: data(c.inicio), fim: dataOu(c.fim) })),
      });
      await tx.finFiscalAliquotaRef.createMany({
        data: t.aliquotasRef.map((a) => ({ tributo: a.tributo, ente: a.ente, aliquota: a.aliquota, inicio: data(a.inicio), fim: dataOu(a.fim) })),
      });
      const v = t.versao;
      await tx.finFiscalVersao.upsert({
        where: { versao: v.versao },
        create: { versao: v.versao, codigo: v.codigo, publicadaEm: data(v.publicadaEm), descricao: v.descricao, commitOrigem: v.commitOrigem },
        update: { codigo: v.codigo, publicadaEm: data(v.publicadaEm), descricao: v.descricao, commitOrigem: v.commitOrigem, carregadaEm: new Date() },
      });
    },
    { timeout: 120_000 },
  );
}

async function main() {
  let pasta = repoArg;
  let temporaria: string | null = null;
  if (!pasta) {
    temporaria = mkdtempSync(join(tmpdir(), "rfb-rtc-"));
    pasta = join(temporaria, "repo");
    console.log(`Clonando ${REPO} …`);
    execFileSync("git", ["clone", "--quiet", "--depth", "1", REPO, pasta], { stdio: "inherit" });
  }

  try {
    const commit = execFileSync("git", ["-C", pasta, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const tabelas = converterTabelasRfb(await lerBase(pasta), { commit });
    const problemas = conferirTabelas(tabelas);

    const v = tabelas.versao;
    console.log(`Base da Receita: ${v.codigo} (versão ${v.versao}) de ${v.publicadaEm}, commit ${commit.slice(0, 7)}`);
    console.log(`  ${v.descricao ?? ""}`);
    console.log(
      `  NBS ${tabelas.nbs.length} · cClassTrib ${tabelas.cclasstrib.length} · reduções ${tabelas.reducoes.length} · ` +
        `NBS×ISS×cClassTrib ${tabelas.nbsClassificacao.length} · alíquotas de referência ${tabelas.aliquotasRef.length}`,
    );
    const saude = tabelas.reducoes.filter((r) => r.cclasstrib === "200029").map((r) => `${r.tributo} ${r.percentual}%`);
    console.log(`  Gabarito saúde 200029: ${saude.join(", ")}`);

    if (problemas.length) {
      console.error(`\nA base NÃO passou na conferência — nada foi gravado:\n- ${problemas.join("\n- ")}`);
      process.exitCode = 1;
      return;
    }

    const prisma = new PrismaClient();
    try {
      const atual = await prisma.finFiscalVersao.findFirst({ orderBy: { versao: "desc" } }).catch(() => null);
      console.log(atual ? `No banco: versão ${atual.versao} (${atual.codigo}), carregada em ${atual.carregadaEm.toISOString()}` : "No banco: nenhuma versão carregada (ou migration não aplicada).");

      if (!confirmar) {
        console.log("\nSimulação. Para gravar: npx tsx scripts/fin-fiscal-carga.ts --confirmar");
        return;
      }
      await gravar(prisma, tabelas);
      console.log(`\nGravado: versão ${v.versao} (${v.codigo}).`);
    } finally {
      await prisma.$disconnect();
    }
  } finally {
    if (temporaria) rmSync(temporaria, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
