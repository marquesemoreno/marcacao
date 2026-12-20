import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/request-auth";
import { refreshAgendaSnapshots } from "@/lib/bridge-agenda-snapshot";

export const maxDuration = 60;

/** De hora em hora (vercel.json): guarda a agenda dos próximos dias de cada clínica com ponte,
 * para o lembrete D-1 sair se ela cair (ver bridge-agenda-snapshot.ts). */
export async function GET(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await refreshAgendaSnapshots());
}
