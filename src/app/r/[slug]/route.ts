import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isLinkPreviewBot, shortLinkTarget, type ShortLinkSource } from "@/lib/short-links";

/** Link curto rastreado: conta o clique (só o número) e manda para o WhatsApp da clínica. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const link = /^[a-z0-9]{4,12}$/.test(slug)
    ? await prisma.shortLink.findUnique({ where: { slug }, select: { id: true, source: true, campaign: true, clinic: { select: { whatsapp: true, active: true } } } })
    : null;
  if (!link || !link.clinic.active || !link.clinic.whatsapp) {
    return new NextResponse("Link não encontrado.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (!isLinkPreviewBot(request.headers.get("user-agent"))) {
    await prisma.shortLink.update({ where: { id: link.id }, data: { clicks: { increment: 1 }, lastClickAt: new Date() } }).catch(() => null);
  }
  return NextResponse.redirect(shortLinkTarget(link.clinic.whatsapp, link.source as ShortLinkSource, link.campaign), {
    status: 302,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
