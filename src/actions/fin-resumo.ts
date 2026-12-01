"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { resumoFinanceiro } from "@/lib/fin/resumo";

/** Início do módulo Financeiro e os números do menu (caixa a tratar, contas a aprovar).
 * Consulta enxuta: sem URLs assinadas nem rateios, só o que o resumo soma. */
export async function getResumoFinanceiro() {
  const ctx = await resolveFinEntidade(undefined, "fin.ver");
  try {
    const [titulos, docs] = await Promise.all([
      prisma.finTitulo.findMany({
        where: { entidadeId: ctx.entidadeId, natureza: "PAGAR", etapa: { notIn: ["PAGO", "CONCILIADO", "CANCELADO"] } },
        select: { etapa: true, valorCentavos: true, parcelas: { orderBy: { numero: "asc" }, take: 1, select: { vencimento: true } } },
        take: 2000,
      }),
      prisma.finDocumento.findMany({
        where: { entidadeId: ctx.entidadeId, status: { in: ["RECEBIDO", "LIDO", "PENDENTE_INFO"] } },
        select: { status: true },
        take: 2000,
      }),
    ]);
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const resumo = resumoFinanceiro(
      titulos.map((t) => ({
        etapa: t.etapa,
        valorCentavos: Number(t.valorCentavos),
        vencimento: t.parcelas[0] ? t.parcelas[0].vencimento.toISOString().slice(0, 10) : null,
      })),
      docs,
      hoje,
    );
    return { ok: true as const, semEscritorio: !ctx.escritorioId, hoje, ...resumo };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false as const };
    throw e;
  }
}
