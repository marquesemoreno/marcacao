import { NoticeError } from "@/lib/notice";
import "server-only";
import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { doctorKey } from "@/lib/tv-call";
import { todayInBahia } from "@/lib/agenda-ui";
import { loadAgenda } from "@/lib/agenda-server";
import type { AgendaItem } from "@/lib/agenda";

/** Login com "chamar" (médico ou quem chama na TV) e o nome de médico ligado a ele. Fora
 * de "use server" de propósito: exportar de lá viraria ação pública. */
export async function requireDoctor() {
  const s = await requireClinicPermission("chamar");
  const user = await prisma.user.findUnique({ where: { id: s.userId }, select: { doctorName: true, clinicRole: true } });
  return { ...s, doctorName: user?.doctorName?.trim() || null, isDoctor: user?.clinicRole === "MEDICO" };
}

export async function getMyPatientsTodayFor(clinicId: string, doctorName: string | null) {
  if (!doctorName) return { items: [] as AgendaItem[] };
  const key = doctorKey(doctorName);
  const { items } = await loadAgenda(clinicId, todayInBahia(), todayInBahia());
  return { items: items.filter((i) => i.doctor && doctorKey(i.doctor) === key) };
}

/** Acha a consulta de hoje do médico logado pelo id — o nome do paciente vem do servidor. */
export async function myItem(ref: { source: "BRIDGE" | "LOCAL"; externalId: string }) {
  const me = await requireDoctor();
  const { items } = await getMyPatientsTodayFor(me.clinicId, me.doctorName);
  const item = items.find((i) => i.source === ref.source && i.externalId === ref.externalId);
  if (!item) throw new NoticeError("Paciente não está na sua agenda de hoje.");
  return { me, item };
}
