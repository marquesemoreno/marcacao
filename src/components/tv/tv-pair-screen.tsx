"use client";

import { useEffect, useState } from "react";
import { TV_PAIR_MINUTES } from "@/lib/tv-pair-code";
import { tvSyncDelayMs } from "@/lib/tv-call";

/** TV sem link: mostra o código até alguém da clínica digitá-lo em Configurações › TV. */
export function TvPairScreen({ clinic }: { clinic?: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let secret: string | null = null;
    let failures = 0;
    const post = async (path: string, body: unknown) => {
      const ctrl = new AbortController(); // AbortSignal.timeout não existe em TV antiga
      const t = setTimeout(() => ctrl.abort(), 15_000);
      try {
        const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        return await res.json();
      } finally {
        clearTimeout(t);
      }
    };
    const tick = async () => {
      try {
        if (!secret) {
          const p = await post("/api/tv/parear", { clinic });
          if (stopped) return;
          secret = p.secret;
          setCode(p.code);
        } else {
          const s = await post("/api/tv/parear/status", { secret });
          if (stopped) return;
          if (s.state === "ready") return window.location.replace(`/tv/${s.token}`);
          if (s.state === "expired") {
            secret = null;
            setCode(null);
          }
        }
        failures = 0;
        setOffline(false);
      } catch {
        if (stopped) return;
        failures += 1;
        setOffline(true);
      }
      timer = setTimeout(tick, failures ? tvSyncDelayMs(failures) : secret ? 4000 : 0);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [clinic]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-[5vw] text-center text-white [color-scheme:dark]">
      <h1 className="text-[clamp(1.5rem,3.4vw,4rem)] font-semibold">Conectar esta TV</h1>
      <p className="mt-[2vh] max-w-[60vw] text-[clamp(1rem,1.9vw,2.25rem)] text-slate-300">
        No computador da clínica, abra <b className="text-white">Configurações › TV da sala de espera</b> e digite este código:
      </p>
      <p className="mt-[6vh] text-[clamp(4rem,13vw,15rem)] font-bold leading-none tabular-nums tracking-[0.06em] text-emerald-400" aria-live="polite">
        {code ? `${code.slice(0, 3)} ${code.slice(3)}` : "··· ···"}
      </p>
      <p className="mt-[6vh] text-[clamp(0.9rem,1.5vw,1.75rem)] text-slate-400" role="status">
        {offline ? "Sem conexão com o Conecta Saúde. Tentando de novo…" : `O código muda a cada ${TV_PAIR_MINUTES} minutos. Esta tela troca sozinha quando for aprovado.`}
      </p>
    </main>
  );
}
