"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveTickerSettings } from "@/actions/tv-call";
import { TICKER_MAX_NOTICES, TICKER_NOTICE_MAX_CHARS } from "@/lib/tv-ticker";
import { panel, SavedTick, useSavedFlash } from "./tv-ui";


/** Letreiro no rodapé da TV: avisos da clínica (um por linha) + notícias de saúde. */
export function TvTickerSettings({ initial }: { initial: { notices: string; news: boolean } }) {
  const [notices, setNotices] = useState(initial.notices);
  const [news, setNews] = useState(initial.news);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  const [tick, flash] = useSavedFlash();
  const lines = notices.split(/\r?\n/).filter((l) => l.trim()).length;

  // Mesma regra da tela: avisos salvam ao sair do campo, notícias ao marcar.
  function save(next: { notices: string; news: boolean }) {
    if (next.notices === saved.notices && next.news === saved.news) return;
    start(async () => {
      try {
        await saveTickerSettings(next);
        setSaved(next);
        flash("ticker");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
      }
    });
  }

  return (
    <section className={panel} aria-labelledby="tv-ticker">
      <h3 id="tv-ticker" className="flex items-center gap-2 text-sm font-semibold">
        Letreiro de avisos e notícias
        {pending ? <Loader2 className="size-3.5 animate-spin text-slate-500" aria-hidden /> : <SavedTick show={tick === "ticker"} />}
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Passa no rodapé da TV o tempo todo. Quando chama uma senha, a chamada aparece por cima.</p>

      <label htmlFor="tv-ticker-notices" className="mt-3 block text-xs font-medium text-slate-600 dark:text-slate-300">
        Avisos da clínica — um por linha (até {TICKER_MAX_NOTICES}, {TICKER_NOTICE_MAX_CHARS} caracteres cada)
      </label>
      <textarea
        id="tv-ticker-notices"
        rows={4}
        value={notices}
        onChange={(e) => setNotices(e.target.value)}
        onBlur={() => save({ notices, news })}
        placeholder={"Dia 15/11 (feriado) não abriremos.\nTraga documento com foto e a carteirinha do convênio.\nVacinação contra a gripe: pergunte na recepção."}
        className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 dark:border-slate-700 dark:bg-slate-900"
      />
      {lines > TICKER_MAX_NOTICES && <p className="text-xs text-amber-700 dark:text-amber-400">Só os {TICKER_MAX_NOTICES} primeiros avisos aparecem.</p>}

      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={news} onChange={(e) => {
            setNews(e.target.checked);
            save({ notices, news: e.target.checked });
          }} className="mt-0.5 size-4 accent-emerald-600" />
        <span>
          Mostrar notícias de saúde
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Manchetes da Agência Brasil (agência pública, reprodução livre citando a fonte), atualizadas a cada 30 minutos. Manchetes sobre morte ou
            violência são puladas automaticamente.
          </span>
        </span>
      </label>

    </section>
  );
}
