import type { Metadata } from "next";
import { getTvLogo, getTvState } from "@/actions/tv-call";
import { ReconnectTv } from "@/components/tv/reconnect-tv";
import { TvCallPanel } from "@/components/tv/tv-call-panel";
import { TvPairScreen } from "@/components/tv/tv-pair-screen";
import { clinicIdForSlug } from "@/lib/tv-pairing";

export const metadata: Metadata = { title: "Painel de chamada", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** TV da sala de espera — abre sem login, só com o link secreto gerado em /clinic/tv.
 * Com o endereço da clínica (/tv/urolaser) mostra só o código de conexão, nunca chamadas. */
export default async function TvPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [state, logoUrl] = await Promise.all([getTvState(token), getTvLogo(token).catch(() => null)]);
  if (!state) {
    if (await clinicIdForSlug(token)) return <TvPairScreen clinic={token} />;
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-slate-950 p-8 text-center text-2xl text-slate-300">
        Link da TV inválido ou desligado.
        <ReconnectTv />
      </main>
    );
  }
  return <TvCallPanel token={token} clinicName={state.clinicName} logoUrl={logoUrl} topic={state.topic} initialCalls={state.calls} initialAlert={state.alert} />;
}
