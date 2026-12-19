import { NextResponse } from "next/server";
import { createMemoryRateLimit } from "@/lib/memory-rate-limit";
import { errorSummary } from "@/lib/safe-error";
import { clinicIdForSlug, startTvPairing } from "@/lib/tv-pairing";

// Uma TV pede 1 código a cada 10 min; a folga cobre várias TVs na mesma internet.
const perIp = createMemoryRateLimit(30, 10 * 60_000);

/** A TV (sem login) pede um código. Ele não mostra nada da clínica: só serve depois de aprovado. */
export async function POST(req: Request) {
  if (perIp.limited(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null)) return NextResponse.json(null, { status: 429 });
  const { clinic } = ((await req.json().catch(() => null)) ?? {}) as { clinic?: unknown };
  try {
    const clinicId = typeof clinic === "string" ? await clinicIdForSlug(clinic) : null;
    if (clinic != null && !clinicId) return NextResponse.json(null, { status: 404 });
    const pairing = await startTvPairing(clinicId);
    return NextResponse.json(pairing, { status: pairing ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[tv] pareamento:", errorSummary(e));
    return NextResponse.json(null, { status: 503 });
  }
}
