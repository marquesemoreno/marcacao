"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { resumoFinanceiro } from "@/lib/fin/resumo";
import { pendenciasEspera, TIPO_ESPERA } from "@/lib/fin/conta-espera";
import { faltantesDaEntidade } from "@/lib/fin/obrigatorias-server";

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
    // Banco a identificar: o que saiu da conciliação sem dono é pendência do fechamento.
    const contaEspera = await prisma.finContaBancaria.findFirst({ where: { entidadeId: ctx.entidadeId, tipo: TIPO_ESPERA }, select: { id: true } }).catch(() => null);
    const movsEspera = contaEspera
      ? await prisma.finMovimento.findMany({ where: { contaBancariaId: contaEspera.id }, select: { id: true, tipo: true, valorCentavos: true, origemId: true, dataCaixa: true, descricao: true, estorno: { select: { id: true } } }, take: 5000 })
      : [];
    const pend = pendenciasEspera(
      movsEspera.map((m) => ({ id: m.id, tipo: m.tipo, valorCentavos: Number(m.valorCentavos), origemId: m.origemId, data: m.dataCaixa.toISOString().slice(0, 10), descricao: m.descricao, estornado: !!m.estorno })),
      hoje,
    );
    const espera = { quantidade: pend.itens.length, valorCentavos: pend.itens.reduce((s, i) => s + i.valorCentavos, 0), maisAntigoDias: pend.maisAntigoDias };
    // Contas obrigatórias que ainda não apareceram no mês (sem a tabela: null).
    const f = await faltantesDaEntidade(ctx.entidadeId, hoje.slice(0, 7)).catch(() => null);
    const obrigatorias = f && { faltam: f.faltantes.length, atrasadas: f.atrasadas.length, valorCentavos: f.faltantes.reduce((s, o) => s + o.valorMedioCentavos, 0), nomes: f.faltantes.map((o) => o.nome) };
    return { ok: true as const, semEscritorio: !ctx.escritorioId, hoje, ...resumo, espera, obrigatorias };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false as const };
    throw e;
  }
}
