import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchBridgeDailyAgendaOrNull, type BridgeDailyAppointment } from "@/lib/hospital-bridge";
import { nextReminderTargetDate } from "@/lib/bridge-reminder";
import { getClinicClosedDays } from "@/lib/clinic-closures-server";
import { isBridgeCheckWindow } from "@/lib/health-alerts";

/** Cópia da agenda da ponte para o lembrete D-1 sair mesmo com ela fora do ar. Motivo: a
 * ponte da Urolaser caiu em 16/12/2026 e ninguém com consulta em 17/12 foi lembrado. */
const DAYS_AHEAD = 3;
const MAX_AGE_MS = 3 * 86_400_000;
/** Antes disso a ponte fora pode ser só o computador da recepção ainda desligado. */
const FALLBACK_FROM_HOUR = 10;

/** Os 3 próximos dias-alvo do lembrete (pula fim de semana, feriado e dia fechado). */
export function nextReminderDays(now: Date, skipWeekends: boolean, closedDays: readonly string[]): string[] {
  const days: string[] = [];
  let from = now;
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const { iso } = nextReminderTargetDate(from, skipWeekends, closedDays);
    days.push(iso);
    from = new Date(`${iso}T12:00:00-03:00`);
  }
  return days;
}

/** De hora em hora (cron agenda-snapshot). Ponte que não respondeu mantém a cópia anterior. */
export async function refreshAgendaSnapshots(now = new Date()): Promise<{ saved: number; unavailable: number }> {
  if (!isBridgeCheckWindow(now)) return { saved: 0, unavailable: 0 };
  const integrations = await prisma.hospitalIntegration.findMany({
    where: { active: true },
    select: { clinicId: true, skipWeekendReminders: true },
  });
  const results = await Promise.all(
    integrations.map(async ({ clinicId, skipWeekendReminders }) => {
      let saved = 0;
      for (const date of nextReminderDays(now, skipWeekendReminders, await getClinicClosedDays(clinicId))) {
        const agenda = await fetchBridgeDailyAgendaOrNull(clinicId, date);
        if (!agenda) return { saved, unavailable: 1 };
        const data = { items: agenda as unknown as Prisma.InputJsonValue, takenAt: now };
        await prisma.bridgeAgendaSnapshot.upsert({
          where: { clinicId_date: { clinicId, date } },
          create: { clinicId, date, ...data },
          update: data,
        });
        saved++;
      }
      return { saved, unavailable: 0 };
    })
  );
  return {
    saved: results.reduce((n, r) => n + r.saved, 0),
    unavailable: results.reduce((n, r) => n + r.unavailable, 0),
  };
}

/** Agenda do dia para o lembrete D-1: a real; com a ponte fora, a partir das 10h, a cópia. */
export async function agendaForReminders(clinicId: string, date: string, now = new Date()): Promise<BridgeDailyAppointment[]> {
  const live = await fetchBridgeDailyAgendaOrNull(clinicId, date);
  if (live) return live;
  const hour = new Date(now.getTime() - 3 * 3_600_000).getUTCHours();
  if (hour < FALLBACK_FROM_HOUR) return [];
  const snapshot = await prisma.bridgeAgendaSnapshot.findUnique({ where: { clinicId_date: { clinicId, date } } });
  if (!snapshot || now.getTime() - snapshot.takenAt.getTime() > MAX_AGE_MS) return [];
  return snapshot.items as unknown as BridgeDailyAppointment[];
}
