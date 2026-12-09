import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClinicSessionOrNull, isClinicManager } from "@/lib/session";
import { isDemoClinicCnpj } from "@/lib/demo-clinic";
import { OAUTH_STATE_MAX_AGE_MS, signOAuthState } from "@/lib/instagram-oauth";
import { buildGoogleAuthorizeUrl } from "@/lib/ads/google-ads";
import { googleAppConfig } from "@/lib/ads/ad-accounts-server";
import { GOOGLE_ADS_NONCE_COOKIE, googleAdsRedirectUri } from "@/lib/ads/google-oauth-route";

export const dynamic = "force-dynamic";

/** GET /api/ads/google/connect — botão "Conectar Google Ads" (gestão). Leva ao consentimento
 * do Google com `state` assinado (clínica + usuário + nonce do cookie); volta em ./callback. */
export async function GET(request: Request) {
  const back = (q: string) => NextResponse.redirect(new URL(`/clinic/marketing?${q}`, request.url));
  const session = await getClinicSessionOrNull();
  if (!session) return NextResponse.redirect(new URL("/entrar", request.url));
  if (!(await isClinicManager(session.userId))) return back("gads=erro&motivo=gestao");

  const clinic = await prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { cnpj: true } });
  if (isDemoClinicCnpj(clinic?.cnpj)) return back("gads=demo");

  const app = googleAppConfig();
  const secret = process.env.NEXTAUTH_SECRET;
  if (!app || !secret) return back("gads=erro&motivo=config");

  const nonce = randomBytes(16).toString("base64url");
  const state = signOAuthState({ clinicId: session.clinicId, userId: session.userId, nonce, issuedAt: Date.now() }, secret);
  const res = NextResponse.redirect(buildGoogleAuthorizeUrl({ clientId: app.clientId, redirectUri: googleAdsRedirectUri(new URL(request.url).origin), state }));
  res.cookies.set(GOOGLE_ADS_NONCE_COOKIE, nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/ads/google",
    maxAge: OAUTH_STATE_MAX_AGE_MS / 1000,
  });
  return res;
}
