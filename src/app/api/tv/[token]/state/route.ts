import { NextResponse } from "next/server";
import { getTvState } from "@/actions/tv-call";

export const dynamic = "force-dynamic";

/** Estado da TV (chamadas + recado). Autenticação: o token secreto do link, que define a clínica
 * (a prévia usa o login). 404 = link desligado. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const state = await getTvState(token);
  return NextResponse.json(state, { status: state ? 200 : 404, headers: { "Cache-Control": "no-store" } });
}
