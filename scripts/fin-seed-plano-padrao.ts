/** Grava o plano de contas PADRÃO (modelo Sinergia) do módulo financeiro.
 *
 * O modelo fica em fin_plano_contas com entidade_id nulo e é copiado para cada entidade
 * nova. A lista vem de src/lib/fin/chart-of-accounts.ts (testada). O script:
 *  - cria a conta que falta e atualiza nome/grupo/aceita-lançamento da que mudou;
 *  - liga cada conta ao pai pelo código ("4.2" → "4");
 *  - folha antiga que virou grupo (CONTAS_DESDOBRADAS, ex.: 4.2 → 4.2.09) leva junto o que
 *    estava nela: rateios dos títulos, rateio padrão, contas obrigatórias, regras de
 *    conciliação e a classificação do ERP. Mesmo grupo da DRE, então nenhum total muda;
 *  - NUNCA apaga: conta que saiu da lista só é informada. Pode rodar de novo.
 *
 * Sem --confirmar o script só MOSTRA o que faria. Nada é gravado.
 *
 * Uso:
 *   npx tsx scripts/fin-seed-plano-padrao.ts
 *   npx tsx scripts/fin-seed-plano-padrao.ts --confirmar
 *
 * Precisa das migrations 20261129010000_fin_tenancy_plano_contas e
 * 20261206150000_fin_plano_contas_fluxo_palavras aplicadas. */
import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { CONTAS_DESDOBRADAS, DEFAULT_CHART, parentCode, validateChart } from "../src/lib/fin/chart-of-accounts";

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
    const data = { nome: conta.nome, grupoDre: conta.grupoDre, aceitaLancamento: conta.aceitaLancamento, paiId, tipoFluxo: conta.tipoFluxo, palavrasChave: conta.palavrasChave };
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
      atual.paiId !== data.paiId ||
      atual.tipoFluxo !== data.tipoFluxo ||
      atual.palavrasChave.join("|") !== data.palavrasChave.join("|");
    if (changed) {
      console.log(`~ ${conta.codigo} ${atual.nome} → ${conta.nome}`);
      updated++;
      if (confirm) await prisma.finPlanoConta.update({ where: { id: atual.id }, data });
    }
  }

  let movidos = 0;
  for (const [antiga, nova] of Object.entries(CONTAS_DESDOBRADAS)) {
    const de = byCode.get(antiga);
    const para = byCode.get(nova);
    if (!de || !para || de.id.startsWith("novo:")) continue;
    const [rateios, obrigatorias, regras, mapeamentos, modelos] = await Promise.all([
      prisma.finTituloRateio.count({ where: { contaId: de.id } }),
      prisma.finContaObrigatoria.count({ where: { contaId: de.id } }),
      prisma.finRegraConciliacao.count({ where: { despesaContaId: de.id } }),
      prisma.finMapeamentoConta.count({ where: { planoCodigo: antiga } }),
      prisma.finRateioModelo.findMany({ where: { contaId: de.id } }),
    ]);
    const total = rateios + obrigatorias + regras + mapeamentos + modelos.length;
    if (!total) continue;
    movidos += total;
    console.log(`> ${antiga} → ${nova}: ${rateios} rateio(s), ${obrigatorias} obrigatória(s), ${regras} regra(s), ${mapeamentos} classificação(ões) do ERP, ${modelos.length} rateio(s) padrão`);
    if (!confirm) continue;
    // O rateio padrão guarda a conta também no nome ("padrao:<contaId>") e em cada linha.
    const trocaConta = (linhas: Prisma.JsonValue) =>
      (Array.isArray(linhas) ? linhas : []).map((l) => (l && typeof l === "object" && !Array.isArray(l) && l.contaId === de.id ? { ...l, contaId: para.id } : l));
    await prisma.$transaction([
      prisma.finTituloRateio.updateMany({ where: { contaId: de.id }, data: { contaId: para.id } }),
      prisma.finContaObrigatoria.updateMany({ where: { contaId: de.id }, data: { contaId: para.id } }),
      prisma.finRegraConciliacao.updateMany({ where: { despesaContaId: de.id }, data: { despesaContaId: para.id } }),
      prisma.finMapeamentoConta.updateMany({ where: { planoCodigo: antiga }, data: { planoCodigo: nova } }),
      ...modelos.map((m) =>
        prisma.finRateioModelo.update({
          where: { id: m.id },
          data: { contaId: para.id, nome: m.nome === `padrao:${de.id}` ? `padrao:${para.id}` : m.nome, linhas: trocaConta(m.linhas) as Prisma.InputJsonValue },
        }),
      ),
    ]);
  }

  const known = new Set(DEFAULT_CHART.map((c) => c.codigo));
  const extras = existing.filter((c) => !known.has(c.codigo));
  for (const c of extras) console.log(`? ${c.codigo} ${c.nome} — está no banco e não na lista (não foi apagada)`);

  console.log(`\n${created} nova(s), ${updated} alterada(s), ${DEFAULT_CHART.length - created - updated} sem mudança, ${movidos} registro(s) levado(s) para a conta detalhada.`);
  if (!confirm) console.log("Simulação: nada foi gravado. Rode com --confirmar para gravar.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
