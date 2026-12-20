"use server";

import { NoticeError } from "@/lib/notice";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireClinicPermission } from "@/lib/session";
import { newShortSlug, shortLinkCampaign, shortLinkDetail, sourceOf } from "@/lib/short-links";

/** Preços e horários › Links curtos. A clínica vem sempre da sessão. */
const PATH = "/clinic/precos";

export type ShortLinkView = {
  id: string;
  slug: string;
  label: string;
  sourceLabel: string;
  code: string;
  clicks: number;
  lastClickAt: Date | null;
  conversations: number;
  scheduled: number;
};

export async function listShortLinks(): Promise<ShortLinkView[]> {
  const { clinicId } = await requireClinicPermission("config");
  const links = await prisma.shortLink.findMany({ where: { clinicId }, orderBy: { createdAt: "desc" } });
  return Promise.all(
    links.map(async (l) => {
      const src = sourceOf(l.source);
      const where = { clinicId, acquisitionChannel: src?.channel ?? "-", acquisitionDetail: shortLinkDetail(l.campaign), createdAt: { gte: l.createdAt } };
      const [conversations, scheduled] = await Promise.all([
        prisma.conversation.count({ where }),
        prisma.conversation.count({ where: { ...where, funnelStage: "AGENDADO" } }),
      ]);
      return {
        id: l.id,
        slug: l.slug,
        label: l.label,
        sourceLabel: src?.label ?? l.source,
        code: `#${l.source}-${l.campaign}`,
        clicks: l.clicks,
        lastClickAt: l.lastClickAt,
        conversations,
        scheduled,
      };
    }),
  );
}

export async function createShortLink(input: { label: string; source: string }) {
  const { clinicId } = await requireClinicPermission("config");
  const label = input.label.trim().slice(0, 60);
  const campaign = shortLinkCampaign(label);
  if (!campaign) throw new NoticeError("Dê um nome ao link (ex.: Bio do Instagram).");
  if (!sourceOf(input.source)) throw new NoticeError("Escolha de onde o paciente vem.");
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { whatsapp: true } });
  if (!clinic?.whatsapp) throw new NoticeError("Cadastre o WhatsApp da clínica antes de criar links.");
  if ((await prisma.shortLink.count({ where: { clinicId } })) >= 50) throw new NoticeError("Limite de 50 links por clínica.");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await prisma.shortLink.create({ data: { clinicId, slug: newShortSlug(), label, source: input.source, campaign } });
      revalidatePath(PATH);
      return;
    } catch (e) {
      if (attempt === 2) throw e;
    }
  }
}

export async function deleteShortLink(id: string) {
  const { clinicId } = await requireClinicPermission("config");
  await prisma.shortLink.deleteMany({ where: { id, clinicId } });
  revalidatePath(PATH);
}
