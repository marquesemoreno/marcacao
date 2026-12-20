"use server";

import { prisma } from "@/lib/prisma";
import { resolveFinEntidade } from "@/lib/fin/fin-access";
import { FIN_OFFICE_ROLES } from "@/lib/fin/fin-permissions";
import { fetchBridgeOpenItems } from "@/lib/hospital-bridge";
import { monthsEnding } from "@/lib/fin/dre-compare";
import { addDays, parseBridgeOpenItems } from "@/lib/fin/open-items";
import { abertosDoConecta, abertosDoErp, baixadoNoMes, caixaPorMes, resultadoResumido } from "@/lib/fin/relatorio";
import { getOwnerDre } from "./fin-dre";
import { getFechamentoMes } from "./fin-fechamento";

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const data = (s: string) => new Date(`${s}T00:00:00Z`);

/** Relatório ao consultor: o mês de um cliente da carteira numa página. Só o escritório de BPO
 * lê (a gestão da clínica não), por isso `entidadeId` é obrigatório e o papel é conferido. */
export async function getRelatorioConsultor(entidadeId: string, month?: string) {
  if (!entidadeId) throw new Error("Não autorizado");
  const ctx = await resolveFinEntidade(entidadeId, "fin.ver");
  if (!(FIN_OFFICE_ROLES as readonly string[]).includes(ctx.papel)) throw new Error("Este relatório é só do escritório de BPO.");

  const hoje = ymd(new Date(Date.now() - 3 * 3600_000));
  // Sem mês na tela: o anterior, que é o que se conversa com o cliente.
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "") ? month! : monthsEnding(hoje.slice(0, 7), 2)[0];
  const meses = monthsEnding(mes, 6);
  const [y, m] = mes.split("-").map(Number);

  const [fechamento, resultado, movs, parcelas, erp] = await Promise.all([
    getFechamentoMes(mes, ctx.entidadeId),
    ctx.clinicId ? lerResultado(mes, ctx.entidadeId) : ({ ok: false, motivo: "SEM_SISTEMA" } as const),
    prisma.finMovimento.findMany({
      where: { entidadeId: ctx.entidadeId, dataCaixa: { gte: data(`${meses[0]}-01`), lte: new Date(Date.UTC(y, m, 0)) } },
      select: { dataCaixa: true, tipo: true, valorCentavos: true, parcela: { select: { titulo: { select: { natureza: true } } } }, estornoDe: { select: { tipo: true, parcela: { select: { titulo: { select: { natureza: true } } } } } } },
    }),
    // Mesma régua do Início: tudo o que não foi pago nem cancelado, inclusive esperando aprovação.
    prisma.finParcela.findMany({
      where: { status: { in: ["ABERTA", "PARCIAL"] }, titulo: { entidadeId: ctx.entidadeId, etapa: { notIn: ["PAGO", "CONCILIADO", "CANCELADO"] } } },
      select: { vencimento: true, valorCentavos: true, titulo: { select: { natureza: true } }, movimentos: { select: { principalCentavos: true } } },
    }),
    ctx.clinicId ? lerAbertosDoErp(ctx.clinicId, hoje) : ({ situacao: "SEM_SISTEMA" } as const),
  ]);

  // Estorno segue o movimento que desfaz: o tipo para o caixa, a conta para o pago e o recebido.
  const lidos = movs.map((mv) => ({
    data: ymd(mv.dataCaixa),
    tipo: mv.tipo === "ESTORNO" && mv.estornoDe ? mv.estornoDe.tipo : mv.tipo,
    natureza: (mv.parcela ?? mv.estornoDe?.parcela)?.titulo.natureza ?? null,
    valorCentavos: Number(mv.valorCentavos),
  }));
  return {
    mes,
    hoje,
    fechamento,
    resultado,
    caixa: caixaPorMes(lidos, meses),
    baixado: baixadoNoMes(lidos, mes),
    conecta: abertosDoConecta(
      parcelas.map((p) => ({ natureza: p.titulo.natureza, vencimento: ymd(p.vencimento), valorCentavos: Number(p.valorCentavos), quitadoCentavos: p.movimentos.reduce((s, x) => s + Number(x.principalCentavos ?? 0), 0) })),
      hoje,
    ),
    erp,
  };
}

async function lerResultado(mes: string, entidadeId: string) {
  const d = await getOwnerDre(mes, entidadeId).catch(() => null);
  if (!d?.ok) return { ok: false as const, motivo: "FALHOU" as const };
  return {
    ok: true as const,
    atual: resultadoResumido(d.dre.secoes),
    anterior: d.secoesAnterior && resultadoResumido(d.secoesAnterior),
    anteriorMes: d.indicadores.anteriorMes,
    parecer: d.parecer,
    semClassificacao: d.dre.naoClassificado.contas.length,
  };
}

async function lerAbertosDoErp(clinicId: string, hoje: string) {
  // Todo o futuro e até 2 anos para trás, como no Balanço.
  const r = await fetchBridgeOpenItems(clinicId, addDays(hoje, -730), addDays(hoje, 3650)).catch(() => null);
  return r?.ok ? { situacao: "OK" as const, ...abertosDoErp(parseBridgeOpenItems(r.data.abertos ?? []).itens, hoje) } : { situacao: "FALHOU" as const };
}
