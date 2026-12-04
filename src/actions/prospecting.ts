"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/session";
import { phoneBR, runProspectFunnel, parseProspectCsv, type FunnelOptions, type FunnelResult } from "@/lib/prospect-funnel";

const MAX_CSV = 5_000_000;

/** Admin › Prospecção: aplica o funil na planilha do MazyOS Scraper. Quem já está em Leads B2B
 * ou Leads MSP sai (o "histórico" da skill). Não grava nada. */
export async function qualifyProspectCsv(csv: string, opts: Omit<FunnelOptions, "contactedPhones">): Promise<FunnelResult & { error?: string }> {
  await requireAdminSession();
  if (csv.length > MAX_CSV) return { stages: [], withSite: 0, nicheTotal: 0, candidates: [], error: "Planilha grande demais (máx. 5 MB)." };
  const rows = parseProspectCsv(csv);
  if (!rows.length) return { stages: [], withSite: 0, nicheTotal: 0, candidates: [], error: "Não achei empresas: a planilha precisa de colunas com nome e telefone." };
  const [partners, msp] = await Promise.all([
    prisma.partnerLead.findMany({ select: { phone: true } }),
    prisma.mspLead.findMany({ select: { phone: true } }),
  ]);
  const contactedPhones = new Set([...partners, ...msp].map((l) => phoneBR(l.phone ?? "")).filter(Boolean));
  const result = runProspectFunnel(rows, { ...opts, contactedPhones });
  return { ...result, candidates: result.candidates.slice(0, 300) };
}

/** Guarda os escolhidos em Leads B2B (status NOVO), com a origem e os números da ficha. */
export async function saveProspectsAsLeads(
  items: { title: string; phone: string; category: string; city: string; neighborhood: string; notes: string }[],
): Promise<{ created: number; skipped: number }> {
  await requireAdminSession();
  let created = 0;
  for (const it of items.slice(0, 300)) {
    const phone = phoneBR(it.phone);
    if (phone.length < 10 || phone.length > 11 || it.title.trim().length < 2) continue;
    const exists = await prisma.partnerLead.findFirst({ where: { phone }, select: { id: true } });
    if (exists) continue;
    await prisma.partnerLead.create({
      data: {
        clinicName: it.title.trim().slice(0, 200),
        phone,
        neighborhood: (it.neighborhood || it.city || "-").slice(0, 120),
        specialties: (it.category || "-").slice(0, 200),
        notes: it.notes.slice(0, 1000),
      },
    });
    created++;
  }
  revalidatePath("/admin/leads");
  return { created, skipped: items.length - created };
}
