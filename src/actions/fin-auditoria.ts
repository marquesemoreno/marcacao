"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { auditarLancamentos, contarAchados } from "@/lib/fin/auditoria";

/** Auditoria de lançamentos (contas a pagar): vencidas sem baixa, baixa faltando no débito
 * automático, grupo errado, sem centro de custo e valor fora do costume do fornecedor. */
export async function getAuditoria(entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  // Um ano para trás basta para o "valor de costume".
  const desde = new Date(Date.parse(`${hoje}T00:00:00Z`) - 400 * 86_400_000);
  try {
    const [titulos, centros] = await Promise.all([
      prisma.finTitulo.findMany({
        where: { entidadeId: ctx.entidadeId, natureza: "PAGAR", etapa: { not: "CANCELADO" }, dataCompetencia: { gte: desde } },
        select: {
          id: true,
          descricao: true,
          etapa: true,
          valorCentavos: true,
          contraparteId: true,
          contraparte: { select: { nome: true } },
          parcelas: { orderBy: { numero: "asc" }, take: 1, select: { vencimento: true, forma: true, status: true } },
          rateios: { orderBy: { ordem: "asc" }, select: { contaId: true, centroCustoId: true, conta: { select: { codigo: true, nome: true, grupoDre: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 3000,
      }),
      prisma.finCentroCusto.count({ where: { entidadeId: ctx.entidadeId, ativo: true } }),
    ]);
    const achados = auditarLancamentos(
      titulos.map((t) => ({
        id: t.id,
        descricao: t.descricao,
        etapa: t.etapa,
        vencimento: t.parcelas[0] ? t.parcelas[0].vencimento.toISOString().slice(0, 10) : null,
        forma: t.parcelas[0]?.forma ?? null,
        valorCentavos: Number(t.valorCentavos),
        grupoChave: t.contraparteId ?? (t.rateios[0] ? `conta:${t.rateios[0].contaId}` : null),
        temBaixa: t.parcelas[0]?.status === "PARCIAL",
        rateios: t.rateios.map((r) => ({ conta: `${r.conta.codigo} ${r.conta.nome}`, grupoDre: r.conta.grupoDre, centroCustoId: r.centroCustoId })),
      })),
      hoje,
      { temCentros: centros > 0 },
    );
    const porId = new Map(titulos.map((t) => [t.id, t]));
    return {
      ok: true as const,
      contagem: contarAchados(achados),
      achados: achados.slice(0, 500).map((a) => {
        const t = porId.get(a.tituloId)!;
        return { ...a, descricao: t.descricao, contraparte: t.contraparte?.nome ?? null, valorCentavos: Number(t.valorCentavos), vencimento: t.parcelas[0] ? t.parcelas[0].vencimento.toISOString().slice(0, 10) : null };
      }),
    };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false as const };
    throw e;
  }
}
