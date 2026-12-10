"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { escadaCaixa, partesDoMovimento } from "@/lib/fin/escada-caixa";
import { caixaDiario } from "@/lib/fin/caixa-diario";
import type { DreGroup } from "@/lib/fin/chart-of-accounts";

/** Fluxo de caixa › escada da margem de contribuição (Prioridade 2, item 12): os movimentos do
 * mês classificados pela conta do plano da conta paga. `recebidoExternoCentavos` = o recebido no
 * sistema da clínica, usado só quando o Conecta não tem recebimento classificado no mês. */
export async function getEscadaCaixa(month: string, entidadeId?: string, recebidoExternoCentavos?: number | null) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const [y, m] = mes.split("-").map(Number);
  const de = new Date(`${mes}-01T00:00:00Z`);
  const ate = new Date(Date.UTC(y, m, 0));
  const parcela = {
    select: { titulo: { select: { rateios: { orderBy: { ordem: "asc" as const }, select: { valorCentavos: true, conta: { select: { codigo: true, nome: true, grupoDre: true } } } } } } },
  };
  try {
    const movs = await prisma.finMovimento.findMany({
      where: { entidadeId: ctx.entidadeId, dataCaixa: { gte: de, lte: ate } },
      select: { id: true, dataCaixa: true, descricao: true, tipo: true, valorCentavos: true, parcela, estornoDe: { select: { tipo: true, parcela } } },
      orderBy: { dataCaixa: "asc" },
      take: 10000,
    });
    const partes = movs.flatMap((mv) => {
      // Estorno segue a classificação do movimento que desfaz (o sinal já vem trocado).
      const tipo = mv.tipo === "ESTORNO" && mv.estornoDe ? mv.estornoDe.tipo : mv.tipo;
      const p = mv.parcela ?? mv.estornoDe?.parcela ?? null;
      const rateio = (p?.titulo.rateios ?? []).map((r) => ({ conta: `${r.conta.codigo} ${r.conta.nome}`, grupo: r.conta.grupoDre as DreGroup, valorCentavos: Number(r.valorCentavos) }));
      return partesDoMovimento({ id: mv.id, data: mv.dataCaixa.toISOString().slice(0, 10), descricao: mv.descricao, tipo, valorCentavos: Number(mv.valorCentavos) }, rateio);
    });
    const externo = typeof recebidoExternoCentavos === "number" && Number.isFinite(recebidoExternoCentavos) && recebidoExternoCentavos > 0 ? Math.round(recebidoExternoCentavos) : null;
    return { ok: true as const, mes, degraus: escadaCaixa(partes, { recebidoExternoCentavos: externo }), movimentos: movs.length };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false as const, mes };
    throw e;
  }
}

/** Fluxo de caixa › dia a dia (Fatia 4e): entrou e saiu por dia nos bancos do Conecta. Mês em
 * curso vai só até hoje, para a média por dia da semana não contar dias que ainda não vieram. */
export async function getCaixaDiario(month: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const [y, m] = mes.split("-").map(Number);
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const fimMes = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const de = `${mes}-01`;
  const ate = fimMes < hoje ? fimMes : hoje;
  if (ate < de) return { ok: true as const, mes, dias: [], porDiaSemana: [] };
  try {
    const movs = await prisma.finMovimento.findMany({
      where: { entidadeId: ctx.entidadeId, dataCaixa: { gte: new Date(`${de}T00:00:00Z`), lte: new Date(`${ate}T00:00:00Z`) } },
      select: { dataCaixa: true, tipo: true, valorCentavos: true, estornoDe: { select: { tipo: true } } },
      take: 20000,
    });
    // Estorno de transferência também é transferência.
    const r = caixaDiario(
      movs.map((mv) => ({ data: mv.dataCaixa.toISOString().slice(0, 10), tipo: mv.tipo === "ESTORNO" && mv.estornoDe ? mv.estornoDe.tipo : mv.tipo, valorCentavos: Number(mv.valorCentavos) })),
      de,
      ate,
    );
    return { ok: true as const, mes, ...r };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { ok: false as const, mes };
    throw e;
  }
}
