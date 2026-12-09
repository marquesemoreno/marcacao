import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getClinicSessionOrNull, isClinicManager } from "@/lib/session";
import { verifyOAuthState } from "@/lib/instagram-oauth";
import { encryptToken } from "@/lib/token-crypto";
import { exchangeGoogleCode } from "@/lib/ads/google-ads";
import { errorText, googleAppConfig, logAdSync, tokenHint } from "@/lib/ads/ad-accounts-server";
import { GOOGLE_ADS_NONCE_COOKIE, googleAdsRedirectUri } from "@/lib/ads/google-oauth-route";

export const dynamic = "force-dynamic";

/** GET /api/ads/google/callback — volta do consentimento do Google. Confere o `state`
 * (assinatura, prazo, nonce do cookie, mesmo usuário/clínica), troca o código pelo refresh
 * token e grava cifrado. A conta (customer id) a gestão escolhe depois, na tela. */
export async function GET(request: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/clinic/marketing?${q}`, request.url));
    res.cookies.delete({ name: GOOGLE_ADS_NONCE_COOKIE, path: "/api/ads/google" });
    return res;
  };
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back("gads=cancelado");

  const state = verifyOAuthState(params.get("state"), process.env.NEXTAUTH_SECRET ?? "");
  const nonce = request.cookies.get(GOOGLE_ADS_NONCE_COOKIE)?.value;
  const session = await getClinicSessionOrNull();
  if (!state || !nonce || state.nonce !== nonce || !session || session.userId !== state.userId || session.clinicId !== state.clinicId) {
    return back("gads=erro&motivo=sessao");
  }
  if (!(await isClinicManager(session.userId))) return back("gads=erro&motivo=gestao");
  const app = googleAppConfig();
  const code = params.get("code")?.trim();
  if (!app) return back("gads=erro&motivo=config");
  if (!code) return back("gads=erro&motivo=codigo");

  try {
    const { refreshToken } = await exchangeGoogleCode({
      code,
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      redirectUri: googleAdsRedirectUri(request.nextUrl.origin),
    });
    const existing = await prisma.adAccountConnection.findUnique({
      where: { clinicId_provider: { clinicId: state.clinicId, provider: "GOOGLE_ADS" } },
      select: { accountId: true },
    });
    const data = {
      refreshToken: encryptToken(refreshToken),
      tokenHint: tokenHint(refreshToken),
      // Primeira vez: a conta é escolhida na tela e até lá nada é enviado. Reconexão: volta a valer.
      status: existing?.accountId ? "ACTIVE" : "PENDING",
      lastError: null,
      connectedByUserId: session.userId,
    };
    await prisma.adAccountConnection.upsert({
      where: { clinicId_provider: { clinicId: state.clinicId, provider: "GOOGLE_ADS" } },
      update: data,
      create: { clinicId: state.clinicId, provider: "GOOGLE_ADS", ...data },
    });
    await logAdSync({ clinicId: state.clinicId, provider: "GOOGLE_ADS", kind: "CONNECT", ok: true, detail: "autorizado; falta escolher a conta" });
    revalidatePath("/clinic/marketing");
    return back("gads=ok");
  } catch (e) {
    await logAdSync({ clinicId: state.clinicId, provider: "GOOGLE_ADS", kind: "CONNECT", ok: false, detail: errorText(e) });
    return back("gads=erro&motivo=google");
  }
}
