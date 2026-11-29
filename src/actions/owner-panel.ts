"use server";

import { requireClinicManager } from "@/lib/session";
import { resolveFinClinic } from "@/lib/fin/fin-access";
import { recordAudit } from "@/lib/audit-server";
import { fetchBridgeFinanceSummary, fetchBridgeOpenItems, fetchBridgeStockSummary } from "@/lib/hospital-bridge";
import { agingBuckets } from "@/lib/fin/aging";
import { weeklyProjection } from "@/lib/fin/cashflow";
import { addDays, mondayOf, parseBridgeOpenItems } from "@/lib/fin/open-items";

/** Mês AAAA-MM → primeiro e último dia. */
function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { inicio: `${month}-01`, fim: `${month}-${String(last).padStart(2, "0")}` };
}

/** Relatórios › Financeiro: contas a receber/pagar do sistema da clínica. Só gestão; auditado. */
export async function getOwnerFinance(month: string, entidadeId?: string) {
  const { clinicId, userId } = await resolveFinClinic(entidadeId, "fin.ver");
  const safeMonth = /^\d{4}-\d{2}$/.test(month) ? month : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
  const { inicio, fim } = monthRange(safeMonth);
  const finance = await fetchBridgeFinanceSummary(clinicId, inicio, fim);
  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { month: safeMonth, aba: "financeiro" } }).catch(() => {});
  return { month: safeMonth, finance };
}

const SEMANAS = 13;

/** Relatórios › Financeiro, parte "daqui para a frente" (módulo financeiro, Fase 1b):
 * idade dos vencidos e projeção semanal das próximas 13 semanas, a partir dos títulos em
 * aberto do sistema da clínica. Só leitura; só gestão; auditado junto com a aba. */
export async function getOwnerCashOutlook(entidadeId?: string) {
  const { clinicId } = await resolveFinClinic(entidadeId, "fin.ver");
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  // Títulos emitidos nos últimos 24 meses; vencimentos até o fim da 13ª semana.
  const desde = addDays(hoje, -730);
  const ate = addDays(mondayOf(hoje), 7 * SEMANAS - 1);
  const raw = await fetchBridgeOpenItems(clinicId, desde, ate);
  if (!raw.ok) return { ok: false as const, reason: raw.reason };
  const { itens, descartadas } = parseBridgeOpenItems(raw.data.abertos ?? []);
  return {
    ok: true as const,
    hoje,
    ultimaBaixa: raw.data.ultimaBaixa,
    descartadas,
    aging: agingBuckets(itens, hoje),
    semanas: weeklyProjection(itens, hoje, SEMANAS),
  };
}

/** Relatórios › Estoque: consumo e compras do sistema da clínica. Só gestão; auditado. */
export async function getOwnerStock() {
  const { clinicId, userId } = await requireClinicManager();
  const stock = await fetchBridgeStockSummary(clinicId);
  await recordAudit({ clinicId, userId, action: "owner_panel.view", entity: "Clinic", entityId: clinicId, before: null, after: { aba: "estoque" } }).catch(() => {});
  return stock;
}
