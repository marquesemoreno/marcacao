"use server";

import { NoticeError } from "@/lib/notice";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicManager } from "@/lib/session";
import { parseClosureInput } from "@/lib/clinic-closures";
import { todayInBahia } from "@/lib/agenda-ui";

/** Dias fechados da clínica (feriado municipal, ponto facultativo, recesso) — só a gestão
 * vê e mexe; a clínica vem sempre da sessão. */

export async function listClinicClosures() {
  const { clinicId } = await requireClinicManager();
  const rows = await prisma.clinicClosure.findMany({
    where: { clinicId, date: { gte: new Date(`${todayInBahia()}T00:00:00Z`) } },
    select: { id: true, date: true, label: true },
    orderBy: { date: "asc" },
  });
  return rows.map((r) => ({ id: r.id, date: r.date.toISOString().slice(0, 10), label: r.label }));
}

export async function addClinicClosure(formData: FormData) {
  const { clinicId } = await requireClinicManager();
  const parsed = parseClosureInput({ date: formData.get("date"), label: formData.get("label") }, todayInBahia());
  if (!parsed.ok) throw new NoticeError(parsed.error);
  const date = new Date(`${parsed.date}T00:00:00Z`);
  await prisma.clinicClosure.upsert({
    where: { clinicId_date: { clinicId, date } },
    create: { clinicId, date, label: parsed.label },
    update: { label: parsed.label },
  });
  revalidatePath("/clinic/precos");
  revalidatePath("/clinic/agenda");
}

export async function removeClinicClosure(id: string) {
  const { clinicId } = await requireClinicManager();
  // deleteMany com clinicId: id de outra clínica não apaga nada.
  await prisma.clinicClosure.deleteMany({ where: { id: String(id).slice(0, 64), clinicId } });
  revalidatePath("/clinic/precos");
  revalidatePath("/clinic/agenda");
}
