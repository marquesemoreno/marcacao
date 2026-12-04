import { prisma } from "@/lib/prisma";
import { previewSiteSchema, renderPreviewSite } from "@/lib/preview-site";

/** Site de prévia público (link mandado ao lead). Fora do Google: noindex na página e no cabeçalho. */
export const dynamic = "force-dynamic";

const SIGNATURE = "TIVDC";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const site = await prisma.previewSite.findUnique({ where: { slug }, select: { dados: true } });
  const parsed = site ? previewSiteSchema.safeParse(site.dados) : null;
  if (!parsed?.success) return new Response("Prévia não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" } });
  return new Response(renderPreviewSite(parsed.data, SIGNATURE), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "public, max-age=60",
    },
  });
}
