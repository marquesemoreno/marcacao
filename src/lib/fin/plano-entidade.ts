import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_CHART, parentCode, type ChartAccount, type DreGroup, type TipoFluxo } from "./chart-of-accounts";
import { compararCodigo, trocarContasRateioPadrao } from "./plano-contas";

/** Plano de contas da empresa. Até a primeira edição ela usa o modelo (linhas com entidadeId
 * nulo); na primeira edição o modelo é copiado para ela (garantirPlanoProprio). Filial usa o
 * plano da matriz (decisão de 03/12/2026). Toda leitura do plano passa por planoDe. */

export async function donoDoPlano(entidadeId: string): Promise<string> {
  const e = await prisma.finEntidade.findUnique({ where: { id: entidadeId }, select: { grupoId: true } });
  return e?.grupoId ?? entidadeId;
}

/** O entidadeId das linhas de FinPlanoConta que valem para a empresa: o da matriz/empresa se
 * já tem plano próprio, senão null (modelo). Use como `where: { entidadeId: await planoDe(id) }`. */
export async function planoDe(entidadeId: string): Promise<string | null> {
  const dono = await donoDoPlano(entidadeId);
  const proprio = await prisma.finPlanoConta.findFirst({ where: { entidadeId: dono }, select: { id: true } });
  return proprio ? dono : null;
}

/** O plano que a DRE da empresa usa. Conta desativada continua: ela tem lançamentos antigos. */
export async function chartDe(entidadeId: string): Promise<ChartAccount[]> {
  const rows = await prisma.finPlanoConta.findMany({
    where: { entidadeId: await planoDe(entidadeId) },
    select: { codigo: true, nome: true, grupoDre: true, aceitaLancamento: true, tipoFluxo: true, palavrasChave: true, ativo: true },
  });
  if (!rows.length) return DEFAULT_CHART;
  return rows
    .map((r) => ({
      codigo: r.codigo,
      nome: r.nome,
      grupoDre: r.grupoDre as DreGroup,
      aceitaLancamento: r.aceitaLancamento,
      tipoFluxo: r.tipoFluxo as TipoFluxo | null,
      palavrasChave: r.palavrasChave,
      ativo: r.ativo,
    }))
    .sort((a, b) => compararCodigo(a.codigo, b.codigo));
}

/** Antes da primeira edição: copia o modelo para a empresa (ou a matriz) e leva para as cópias
 * tudo o que ela e as filiais já lançaram (rateios, obrigatórias, regras, rateio padrão).
 * Tudo numa transação. Duas cópias ao mesmo tempo: a segunda bate no código único e usa a
 * primeira. Devolve o entidadeId dono do plano. */
export async function garantirPlanoProprio(entidadeId: string): Promise<string> {
  const dono = await donoDoPlano(entidadeId);
  try {
    await prisma.$transaction(
      async (tx) => {
        if (await tx.finPlanoConta.findFirst({ where: { entidadeId: dono }, select: { id: true } })) return;
        const modelo = await tx.finPlanoConta.findMany({ where: { entidadeId: null } });

        // Nível por nível, para cada conta já achar a cópia do pai.
        const copia = new Map<string, string>(); // código → id da cópia
        const niveis = [...new Set(modelo.map((c) => c.codigo.split(".").length))].sort();
        for (const nivel of niveis) {
          const doNivel = modelo.filter((c) => c.codigo.split(".").length === nivel).sort((a, b) => compararCodigo(a.codigo, b.codigo));
          const criadas = await tx.finPlanoConta.createManyAndReturn({
            data: doNivel.map((c) => {
              const pai = parentCode(c.codigo);
              return {
                entidadeId: dono,
                paiId: pai ? (copia.get(pai) ?? null) : null,
                codigo: c.codigo,
                nome: c.nome,
                grupoDre: c.grupoDre,
                aceitaLancamento: c.aceitaLancamento,
                origem: c.origem,
                origemId: c.origemId,
                ativo: c.ativo,
                papelSistema: c.papelSistema,
                tipoFluxo: c.tipoFluxo,
                palavrasChave: c.palavrasChave,
              };
            }),
            select: { id: true, codigo: true },
          });
          for (const c of criadas) copia.set(c.codigo, c.id);
        }
        const novoId = new Map(modelo.flatMap((c) => (copia.has(c.codigo) ? [[c.id, copia.get(c.codigo)!] as const] : [])));

        const ents = { in: [dono, ...(await tx.finEntidade.findMany({ where: { grupoId: dono }, select: { id: true } })).map((f) => f.id)] };
        // Só as contas que a empresa usa (poucas), não as 77 vezes 4 tabelas.
        const [rateios, obrigatorias, regras, modelos, contatos] = await Promise.all([
          tx.finTituloRateio.findMany({ where: { titulo: { entidadeId: ents } }, distinct: ["contaId"], select: { contaId: true } }),
          tx.finContaObrigatoria.findMany({ where: { entidadeId: ents }, distinct: ["contaId"], select: { contaId: true } }),
          tx.finRegraConciliacao.findMany({ where: { entidadeId: ents, despesaContaId: { not: null } }, distinct: ["despesaContaId"], select: { despesaContaId: true } }),
          tx.finRateioModelo.findMany({ where: { entidadeId: ents }, select: { id: true, nome: true, contaId: true, linhas: true } }),
          tx.finContraparte.findMany({ where: { entidadeId: ents, contaPadraoId: { not: null } }, distinct: ["contaPadraoId"], select: { contaPadraoId: true } }),
        ]);
        for (const { contaId } of rateios) {
          const para = novoId.get(contaId);
          if (para) await tx.finTituloRateio.updateMany({ where: { contaId, titulo: { entidadeId: ents } }, data: { contaId: para } });
        }
        for (const { contaId } of obrigatorias) {
          const para = novoId.get(contaId);
          if (para) await tx.finContaObrigatoria.updateMany({ where: { contaId, entidadeId: ents }, data: { contaId: para } });
        }
        for (const { despesaContaId } of regras) {
          const para = despesaContaId && novoId.get(despesaContaId);
          if (para) await tx.finRegraConciliacao.updateMany({ where: { despesaContaId, entidadeId: ents }, data: { despesaContaId: para } });
        }
        for (const { contaPadraoId } of contatos) {
          const para = contaPadraoId && novoId.get(contaPadraoId);
          if (para) await tx.finContraparte.updateMany({ where: { contaPadraoId, entidadeId: ents }, data: { contaPadraoId: para } });
        }
        for (const m of modelos) {
          const r = trocarContasRateioPadrao(m, novoId);
          await tx.finRateioModelo.update({ where: { id: m.id }, data: { ...r, linhas: r.linhas as Prisma.InputJsonValue } });
        }
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  return dono;
}
