import "server-only";
import { prisma } from "@/lib/prisma";
import { loadAgenda } from "@/lib/agenda-server";
import { errorSummary } from "@/lib/safe-error";
import { detectionWindow, matchRealizations, toAgendaVisit, type IndicationKind } from "@/lib/clinical-indication";

/** Fecha como REALIZADA as indicações de exame/procedimento cujo paciente voltou na agenda.
 * Roda na leitura (lista e Caminho do dinheiro), sem cron. Devolve os ids fechados; agenda fora
 * do ar não quebra quem chamou. Sem checar sessão — quem chama já checou. */
export async function autoCloseRealizedIndications(clinicId: string, today: string): Promise<string[]> {
  const open = await prisma.clinicalIndication.findMany({
    where: { clinicId, status: "ABERTA", kind: { not: "CIRURGIA" }, phone: { not: null } },
    orderBy: { day: "asc" },
    take: 500,
    select: { id: true, kind: true, phone: true, day: true, sourceKey: true },
  });
  if (open.length === 0) return [];
  try {
    const { from, to } = detectionWindow(open[0].day, today);
    const { items } = await loadAgenda(clinicId, from, to);
    const ids = matchRealizations(
      open.map((i) => ({ id: i.id, kind: i.kind as IndicationKind, phone: i.phone, createdDay: i.day, sourceKey: i.sourceKey })),
      items.map(toAgendaVisit),
      today,
    );
    if (ids.length === 0) return [];
    await prisma.clinicalIndication.updateMany({
      where: { id: { in: ids }, clinicId, status: "ABERTA" },
      data: { status: "REALIZADA", resolvedBy: "AUTO", resolvedAt: new Date() },
    });
    return ids;
  } catch (error) {
    console.error("Falha na detecção de indicações realizadas:", errorSummary(error));
    return [];
  }
}
