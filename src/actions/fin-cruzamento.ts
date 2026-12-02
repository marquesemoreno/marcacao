"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { fetchBridgeBiBilling } from "@/lib/hospital-bridge";
import { cruzarMes } from "@/lib/fin/cruzamento";

/** Relatórios › Cruzamento (Prioridade 2, item 11): faturado no ERP × notas emitidas × entradas
 * no extrato do banco, no mesmo mês. Só leitura. */
export async function getCruzamento(month: string, entidadeId?: string) {
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const [y, m] = mes.split("-").map(Number);
  const inicio = `${mes}-01`;
  const fim = `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const de = new Date(`${inicio}T00:00:00Z`);
  const ate = new Date(`${fim}T00:00:00Z`);
  if (!ctx.clinicId) return { mes, ok: false as const, reason: "unavailable" as const };

  const billing = await fetchBridgeBiBilling(ctx.clinicId, inicio, fim, inicio);
  if (!billing.ok) return { mes, ok: false as const, reason: billing.reason };
  try {
    const [notas, linhas] = await Promise.all([
      prisma.finNotaFiscal.findMany({
        where: { entidadeId: ctx.entidadeId, direcao: "EMITIDA", situacao: "NORMAL", emissao: { gte: de, lte: ate } },
        select: { tomadorTipo: true, tomadorDocumento: true, tomadorNome: true, valorTotalCentavos: true },
        take: 5000,
      }),
      // Entradas no extrato (o que o banco diz que entrou), sem as ignoradas e sem transferência entre contas.
      prisma.finExtratoLinha.findMany({
        where: { entidadeId: ctx.entidadeId, data: { gte: de, lte: ate }, valorCentavos: { gt: 0 }, status: { not: "IGNORADA" } },
        select: { valorCentavos: true, descricao: true, conciliacoes: { where: { desfeitaEm: null }, select: { movimento: { select: { tipo: true } } } } },
        take: 10000,
      }),
    ]);
    const recebidos = linhas
      .filter((l) => !l.conciliacoes.some((c) => c.movimento.tipo === "TRANSFERENCIA"))
      .map((l) => ({ valorCentavos: Number(l.valorCentavos), descricao: l.descricao }));
    const r = cruzarMes({
      convenios: billing.data.convenios ?? {},
      guias: billing.data.guias ?? [],
      notas: notas.map((n) => ({ tomadorTipo: n.tomadorTipo, tomadorDocumento: n.tomadorDocumento, tomadorNome: n.tomadorNome, valorCentavos: Number(n.valorTotalCentavos) })),
      recebidos,
    });
    return { mes, ok: true as const, ...r, temExtrato: linhas.length > 0, temNotas: notas.length > 0 };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2021") return { mes, ok: false as const, reason: "migration" as const };
    throw e;
  }
}
