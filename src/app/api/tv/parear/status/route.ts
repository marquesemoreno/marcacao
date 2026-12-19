import { NextResponse } from "next/server";
import { tvPairingStatus } from "@/lib/tv-pairing";

/** POST para o segredo da TV não ir no endereço (que fica em log). */
export async function POST(req: Request) {
  const { secret } = ((await req.json().catch(() => null)) ?? {}) as { secret?: unknown };
  return NextResponse.json(await tvPairingStatus(typeof secret === "string" ? secret : ""), { headers: { "Cache-Control": "no-store" } });
}
