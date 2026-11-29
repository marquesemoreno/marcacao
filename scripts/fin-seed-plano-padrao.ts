/** Grava o plano de contas PADRÃO (modelo Sinergia) do módulo financeiro.
 *
 * O modelo fica em fin_plano_contas com entidade_id nulo e é copiado para cada entidade
 * nova. A lista vem de src/lib/fin/chart-of-accounts.ts (testada). O script:
 *  - cria a conta que falta e atualiza nome/grupo/aceita-lançamento da que mudou;
 *  - liga cada conta ao pai pelo código ("4.2" → "4");
 *  - NUNCA apaga: conta que saiu da lista só é informada. Pode rodar de novo.
 *
 * Sem --confirmar o script só MOSTRA o que faria. Nada é gravado.
 *
 * Uso:
 *   npx tsx scripts/fin-seed-plano-padrao.ts
 *   npx tsx scripts/fin-seed-plano-padrao.ts --confirmar
 *
 * Precisa da migration 20261129010000_fin_tenancy_plano_contas aplicada. */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_CHART, parentCode, validateChart } from "../src/lib/fin/chart-of-accounts";

const prisma = new PrismaClient();
const confirm = process.argv.includes("--confirmar");

async function main() {
  const problems = validateChart(DEFAULT_CHART);
  if (problems.length) throw new Error(`Plano padrão inconsistente:\n${problems.join("\n")}`);

  const existing = await prisma.finPlanoConta.findMany({ where: { entidadeId: null } });
  const byCode = new Map(existing.map((c) => [c.codigo, c]));
  const depth = (codigo: string) => codigo.split(".").length;
  const ordered = [...DEFAULT_CHART].sort((a, b) => depth(a.codigo) - depth(b.codigo) || a.codigo.localeCompare(b.codigo));

  let created = 0;
  let updated = 0;
  for (const conta of ordered) {
    const pai = parentCode(conta.codigo);
    const paiId = pai ? (byCode.get(pai)?.id ?? null) : null;
    const data = { nome: conta.nome, grupoDre: conta.grupoDre, aceitaLancamento: conta.aceitaLancamento, paiId };
    const atual = byCode.get(conta.codigo);

    if (!atual) {
      console.log(`+ ${conta.codigo} ${conta.nome}`);
      created++;
      if (confirm) {
        const row = await prisma.finPlanoConta.create({ data: { ...data, codigo: conta.codigo, entidadeId: null } });
        byCode.set(conta.codigo, row);
      } else {
        // Simulação: um id de mentira para os filhos acharem o pai.
        byCode.set(conta.codigo, { id: `novo:${conta.codigo}` } as (typeof existing)[number]);
      }
      continue;
    }

    const changed =
      atual.nome !== data.nome ||
      atual.grupoDre !== data.grupoDre ||
      atual.aceitaLancamento !== data.aceitaLancamento ||
      atual.paiId !== data.paiId;
    if (changed) {
      console.log(`~ ${conta.codigo} ${atual.nome} → ${conta.nome}`);
      updated++;
      if (confirm) await prisma.finPlanoConta.update({ where: { id: atual.id }, data });
    }
  }

  const known = new Set(DEFAULT_CHART.map((c) => c.codigo));
  const extras = existing.filter((c) => !known.has(c.codigo));
  for (const c of extras) console.log(`? ${c.codigo} ${c.nome} — está no banco e não na lista (não foi apagada)`);

  console.log(`\n${created} nova(s), ${updated} alterada(s), ${DEFAULT_CHART.length - created - updated} sem mudança.`);
  if (!confirm) console.log("Simulação: nada foi gravado. Rode com --confirmar para gravar.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
