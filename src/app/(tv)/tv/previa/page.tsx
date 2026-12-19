import type { Metadata } from "next";
import Link from "next/link";
import { getTvLogo, getTvState } from "@/actions/tv-call";
import { TvCallPanel } from "@/components/tv/tv-call-panel";
import { TV_PREVIEW_TOKEN } from "@/lib/tv-call";

export const metadata: Metadata = { title: "Prévia da TV", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Prévia da TV para quem está logado na clínica: vídeos, letreiro, fundo e logo atuais, sem chamadas. */
export default async function TvPreviewPage() {
  const [state, logoUrl] = await Promise.all([getTvState(TV_PREVIEW_TOKEN), getTvLogo(TV_PREVIEW_TOKEN).catch(() => null)]);
  if (!state) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-950 p-8 text-center text-xl text-slate-300">
        A prévia só abre com login de quem configura a TV.
        <Link href="/entrar?callbackUrl=%2Ftv%2Fprevia" className="rounded-full bg-emerald-600 px-5 py-2 text-base font-semibold text-white">
          Entrar
        </Link>
      </main>
    );
  }
  return (
    <>
      <TvCallPanel token={TV_PREVIEW_TOKEN} clinicName={state.clinicName} logoUrl={logoUrl} topic={null} initialCalls={[]} initialAlert={state.alert} />
      <div className="pointer-events-none fixed left-1/2 top-3 z-50 -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-sm font-medium text-white">
        Prévia — só você vê. As chamadas de pacientes não aparecem aqui.
      </div>
    </>
  );
}
