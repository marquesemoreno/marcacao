import "server-only";
import { prisma } from "@/lib/prisma";

/** Dias fechados da clínica (AAAA-MM-DD) de 1 ano atrás em diante — tabela pequena; a Agenda
 * navega para trás e os lembretes olham só os próximos dias. */
export async function getClinicClosedDays(clinicId: string): Promise<string[]> {
  const rows = await prisma.clinicClosure.findMany({
    where: { clinicId, date: { gte: new Date(Date.now() - 366 * 86_400_000) } },
    select: { date: true },
    orderBy: { date: "asc" },
  });
  return rows.map((r) => r.date.toISOString().slice(0, 10));
}
