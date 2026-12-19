"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { clearTvAlert, showTvAlert } from "@/actions/tv-call";
import { TV_ALERT_MAX_CHARS, TV_ALERT_MINUTES, type TvAlert } from "@/lib/tv-call";
import { input, panel } from "./tv-ui";

/** Recado que aparece na hora em todas as TVs da clínica e some sozinho. */
export function TvAlertSettings({ initial }: { initial: TvAlert | null }) {
  const [alert, setAlert] = useState(initial);
  const [text, setText] = useState("");
  const [minutes, setMinutes] = useState(5);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!alert) return;
    const t = setTimeout(() => setAlert(null), alert.remainingMs);
    return () => clearTimeout(t);
  }, [alert]);

  const send = () =>
    start(async () => {
      const r = await showTvAlert({ text, minutes }).catch(() => ({ ok: false as const, error: "Não foi possível mostrar o recado. Tente de novo." }));
      if (!r.ok) return void toast.error(r.error);
      setAlert(r.alert);
      setText("");
      toast.success("Recado enviado para as TVs.");
    });
  const clear = () =>
    start(async () => {
      const ok = await clearTvAlert().then(() => true, () => false);
      if (ok) setAlert(null);
      else toast.error("Não foi possível tirar o recado. Tente de novo.");
    });

  return (
    <section className={panel} aria-labelledby="tv-alert">
      <h2 id="tv-alert" className="text-sm font-semibold">Recado na TV agora</h2>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        Aparece em segundos em todas as TVs da clínica e é falado uma vez. A chamada de paciente sempre passa na frente. Não escreva nome de paciente.
      </p>
      {alert && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
          <p className="min-w-0 break-words" role="status"><span className="font-semibold">Na TV:</span> {alert.text}</p>
          <button type="button" disabled={pending} onClick={clear} className="h-8 rounded-full bg-white px-3 text-xs font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60 dark:bg-white/10 dark:text-slate-100 dark:hover:bg-white/15">
            Tirar da TV
          </button>
        </div>
      )}
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          aria-label="Recado"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={TV_ALERT_MAX_CHARS}
          placeholder="Ex.: O atendimento está com 30 minutos de atraso."
          className={`${input} min-w-56 flex-1`}
        />
        <select aria-label="Por quanto tempo" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={input}>
          {TV_ALERT_MINUTES.map((m) => (
            <option key={m} value={m}>{m === 60 ? "1 hora" : `${m} min`}</option>
          ))}
        </select>
        <button type="submit" disabled={pending || !text.trim()} className="h-9 rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
          {alert ? "Trocar recado" : "Mostrar na TV"}
        </button>
      </form>
    </section>
  );
}
