"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Megaphone, Volume2, WifiOff } from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase-client";
import { getTvBackground, getTvMedia, getTvTicker, type TvMediaView } from "@/actions/tv-call";
import { TvBackdrop } from "./tv-backdrop";
import { isLightTvBackground, type TvBackground } from "@/lib/tv-background";
import { ReconnectTv } from "./reconnect-tv";
import { TvTicker } from "./tv-ticker";
import type { TickerItem } from "@/lib/tv-ticker";
import { TvMediaStage } from "./tv-media-stage";
import { isFreshCall, mergeCallHistory, pushCallHistory, tvSpokenText, tvSyncDelayMs, type TvAlert, type TvCall, type TvState } from "@/lib/tv-call";
import { audioUnlocked, autoUnlockAudio, playChime, speak, stopSpeaking, unlockAudio } from "@/lib/tv-audio";

const fmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** TV da sala de espera: chamada atual em destaque, últimas 4 no rodapé. O Realtime só
 * avisa que há novidade; a TV busca o estado com o token e confere a cada 20 s caso um aviso se
 * perca. As chamadas entram numa fila: gongo + voz uma de cada vez, e passam na frente do recado. */
export function TvCallPanel({ token, clinicName, logoUrl = null, topic, initialCalls, initialAlert = null }: { token: string; clinicName: string; logoUrl?: string | null; topic: string | null; initialCalls: TvCall[]; initialAlert?: TvAlert | null }) {
  const [calls, setCalls] = useState<TvCall[]>(initialCalls);
  const [soundOn, setSoundOn] = useState(false);
  const [flash, setFlash] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [revoked, setRevoked] = useState(false);
  const [media, setMedia] = useState<TvMediaView[]>([]);
  const [ticker, setTicker] = useState<TickerItem[]>([]);
  const [bg, setBg] = useState<TvBackground>("LISO");
  const seen = useRef(new Set(initialCalls.map((c) => c.id)));
  const queue = useRef<TvCall[]>([]);
  const busy = useRef(false);
  const [alert, setAlert] = useState<TvAlert | null>(initialAlert);
  const [alertTalking, setAlertTalking] = useState(false);
  const alertTalkingRef = useRef(false); // enqueue precisa do valor do momento
  const seenAlert = useRef(initialAlert?.id ?? null);
  const alertToSay = useRef<string | null>(null);
  const [offline, setOffline] = useState(false);
  const failures = useRef(0);

  const drain = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length || alertToSay.current) {
      const call = queue.current.shift();
      if (!call) {
        const text = alertToSay.current!;
        alertToSay.current = null;
        if (!audioUnlocked()) continue;
        setAlertTalking((alertTalkingRef.current = true));
        await playChime();
        if (!queue.current.length) await speak(text);
        setAlertTalking((alertTalkingRef.current = false));
        continue;
      }
      setCalls((h) => pushCallHistory(h, call));
      setFlash(true);
      if (audioUnlocked()) {
        await playChime();
        await speak(tvSpokenText(call));
        await new Promise((r) => setTimeout(r, 600));
        await speak(tvSpokenText(call)); // repete uma vez, como nos painéis de clínica
      } else {
        await new Promise((r) => setTimeout(r, 4000));
      }
      setFlash(false);
      await new Promise((r) => setTimeout(r, 800));
    }
    busy.current = false;
  }, []);

  const enqueue = useCallback(
    (call: TvCall) => {
      if (seen.current.has(call.id)) return;
      seen.current.add(call.id);
      queue.current.push(call);
      if (alertTalkingRef.current) stopSpeaking();
      void drain();
    },
    [drain],
  );

  useEffect(() => {
    void autoUnlockAudio().then(setSoundOn);
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const applyState = useCallback(
    (state: TvState) => {
      const unseen = state.calls.filter((c) => !seen.current.has(c.id));
      const stale = unseen.filter((c) => !isFreshCall(c, state.now));
      if (stale.length) {
        stale.forEach((c) => seen.current.add(c.id));
        setCalls((h) => mergeCallHistory(h, stale));
      }
      for (const c of unseen.filter((c) => isFreshCall(c, state.now)).reverse()) enqueue(c);
      setAlert(state.alert);
      if (!state.alert) alertToSay.current = null;
      else if (state.alert.id !== seenAlert.current) {
        seenAlert.current = state.alert.id;
        alertToSay.current = state.alert.text;
        void drain();
      }
    },
    [enqueue, drain],
  );

  // Busca o estado: na hora quando o Realtime avisa ou a internet volta, e de 20 em 20 s por
  // garantia. Endereço fixo em vez de server action: continua valendo depois de um deploy.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let again = false;
    let stopped = false;
    const sync = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      clearTimeout(timer);
      // AbortSignal.timeout e dvh não existem em TV antiga (Chrome < 103/108).
      const ctrl = new AbortController();
      const limit = setTimeout(() => ctrl.abort(), 15_000);
      try {
        const res = await fetch(`/api/tv/${token}/state`, { cache: "no-store", signal: ctrl.signal });
        if (stopped) return;
        if (res.status === 404) return setRevoked(true);
        if (!res.ok) throw new Error(String(res.status));
        const state = (await res.json()) as TvState;
        if (stopped) return;
        failures.current = 0;
        setOffline(false);
        applyState(state);
      } catch {
        if (stopped) return;
        failures.current += 1;
        // Uma falha solta não assusta a sala; duas seguidas mostram o aviso.
        if (failures.current >= 2) setOffline(true);
      } finally {
        clearTimeout(limit);
        running = false;
      }
      timer = setTimeout(sync, again ? 0 : tvSyncDelayMs(failures.current));
      again = false;
    };
    const now = () => void sync();
    timer = setTimeout(sync, 20_000);
    window.addEventListener("online", now);
    const supabase = topic ? getSupabaseClient() : null;
    const channel = supabase
      ?.channel(topic!)
      .on("broadcast", { event: "call_patient" }, now)
      .on("broadcast", { event: "notice" }, now)
      .subscribe((status) => status === "SUBSCRIBED" && now()); // também ao reconectar: pega o que perdeu
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", now);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [topic, token, applyState]);

  // O recado sai da tela na hora certa, mesmo sem internet.
  useEffect(() => {
    if (!alert) return;
    const t = setTimeout(() => setAlert(null), alert.remainingMs);
    return () => clearTimeout(t);
  }, [alert]);

  // Vídeos/propaganda/música: carrega e confere a cada 5 min (mudanças na configuração).
  useEffect(() => {
    const load = () => void getTvMedia(token).then((m) => m && setMedia(m)).catch(() => {});
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => clearInterval(t);
  }, [token]);

  // Letreiro (avisos + notícias de saúde) e fundo do painel: confere a cada 15 min.
  useEffect(() => {
    const load = () => {
      void getTvTicker(token).then((t) => t && setTicker(t)).catch(() => {});
      void getTvBackground(token).then((b) => b && setBg(b)).catch(() => {});
    };
    load();
    const t = setInterval(load, 15 * 60_000);
    return () => clearInterval(t);
  }, [token]);

  // Recarrega a página 1×/dia de madrugada (TV ligada direto, vazamento de memória). Sem internet,
  // espera ela voltar: recarregar offline deixaria a TV na página de erro do navegador.
  useEffect(() => {
    let due = false;
    const t = setInterval(() => {
      const d = new Date();
      if (d.getHours() === 4 && d.getMinutes() < 1) due = true;
      if (due && navigator.onLine && failures.current === 0) window.location.reload();
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  if (revoked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-slate-950 p-8 text-center text-2xl text-slate-300">
        Esta TV foi desligada em Configurações › TV.
        <ReconnectTv />
      </div>
    );
  }

  const [current, ...history] = calls;
  const hasMedia = media.length > 0;
  const th = tvTheme(bg);

  if (hasMedia) {
    return (
      <div className={`relative isolate flex h-screen flex-col ${th.root}`}>
        <TvBackdrop mode={bg} dim={flash} />
        <Header th={th} clinicName={clinicName} logoUrl={logoUrl} soundOn={soundOn} onUnlock={async () => setSoundOn(await unlockAudio())} now={now} offline={offline} />
        {alert && <AlertBanner text={alert.text} light={th.light} />}
        <div className="grid min-h-0 flex-1 grid-cols-[7fr_3fr] gap-[1.5vw] px-[2vw] pb-[2vh]">
          <TvMediaStage items={media} ducked={flash || alertTalking} soundOn={soundOn} light={th.light} />
          <aside className="flex min-h-0 flex-col gap-[1.5vh]" aria-live="assertive">
            <div className={`rounded-[1.2vw] border-4 px-[1.5vw] py-[3vh] text-center ${flash ? th.flashCard : `${th.cardBorder} ${th.card}`}`}>
              <p className={`text-[clamp(0.9rem,1.4vw,1.75rem)] uppercase tracking-[0.2em] ${th.label}`}>{current ? "Chamando" : "Aguarde ser chamado"}</p>
              {current && (
                <>
                  <p className="mt-[1vh] text-[clamp(2rem,4.2vw,5.5rem)] font-bold leading-none">{current.displayName}</p>
                  <p className={`mt-[2vh] text-[clamp(1.25rem,2.6vw,3.25rem)] font-semibold ${th.room}`}>{current.room ?? "Recepção"}</p>
                  {current.doctor && <p className={`mt-[0.5vh] text-[clamp(1rem,1.6vw,2rem)] ${th.sub}`}>{current.doctor}</p>}
                </>
              )}
            </div>
            <p className={`text-[clamp(0.8rem,1.1vw,1.25rem)] font-semibold uppercase tracking-widest ${th.muted}`}>Últimas chamadas</p>
            <ol className="flex min-h-0 flex-col gap-[1vh] overflow-hidden">
              {history.slice(0, 4).map((c) => (
                <li key={c.id} className={`rounded-xl ${th.card} ${th.light ? `border ${th.cardBorder}` : ""} px-[1.2vw] py-[1vh]`}>
                  <p className="truncate text-[clamp(1rem,1.8vw,2.25rem)] font-semibold">{c.displayName}</p>
                  <p className={`truncate text-[clamp(0.8rem,1.2vw,1.5rem)] ${th.room}`}>
                    {c.room ?? "Recepção"} <span className={`${th.muted} tabular-nums`}>· {fmt.format(new Date(c.calledAt))}</span>
                  </p>
                </li>
              ))}
            </ol>
          </aside>
        </div>
        <TvTicker items={ticker} hidden={flash} light={th.light} />
        {flash && current && <FocusOverlay call={current} th={th} />}
      </div>
    );
  }

  return (
    <div className={`relative isolate flex min-h-screen flex-col ${th.root}`}>
      <TvBackdrop mode={bg} dim={flash} />
      <header className="flex items-center justify-between px-[3vw] py-[2vh]">
        <ClinicBrand th={th} clinicName={clinicName} logoUrl={logoUrl} size="lg" />
        <div className="flex items-center gap-4">
          {offline && <OfflineTag th={th} />}
          {!soundOn && (
            <button
              type="button"
              onClick={async () => setSoundOn(await unlockAudio())}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-lg font-bold text-slate-950 animate-pulse"
            >
              <Volume2 className="h-6 w-6" aria-hidden /> Toque para ativar o som
            </button>
          )}
          <button
            type="button"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
            className={`rounded-lg p-2 ${th.icon}`}
            aria-label="Tela cheia"
          >
            <Maximize className="h-6 w-6" />
          </button>
          <p className={`text-[clamp(1.25rem,3vw,3rem)] font-semibold tabular-nums ${th.clock}`}>{fmt.format(now)}</p>
        </div>
      </header>
      {alert && <AlertBanner text={alert.text} light={th.light} />}

      <main className="flex flex-1 flex-col items-center justify-center px-[4vw] text-center" aria-live="assertive">
        {current ? (
          <div className={`w-full rounded-[2vw] border-4 px-[4vw] py-[5vh] transition-colors duration-500 ${flash ? th.flashCard : `${th.cardBorder} ${th.card}`}`}>
            <p className={`text-[clamp(1rem,2.2vw,2.5rem)] font-medium uppercase tracking-[0.2em] ${th.label}`}>
              {current.attempt > 1 ? `Chamando de novo · ${current.attempt}ª vez` : "Chamando"}
            </p>
            <p className="mt-[2vh] text-[clamp(3rem,9vw,11rem)] font-bold leading-none tracking-tight">{current.displayName}</p>
            <p className={`mt-[4vh] text-[clamp(2rem,5vw,6rem)] font-semibold ${th.room}`}>{current.room ?? "Recepção"}</p>
            {current.doctor && <p className={`mt-[1.5vh] text-[clamp(1.25rem,2.8vw,3.25rem)] ${th.sub}`}>{current.doctor}</p>}
          </div>
        ) : (
          <p className={`text-[clamp(1.5rem,4vw,4rem)] ${th.muted}`}>Aguarde ser chamado</p>
        )}
      </main>

      <footer className={`border-t ${th.divider} px-[3vw] py-[2.5vh]`}>
        <p className={`mb-[1.5vh] text-[clamp(0.9rem,1.4vw,1.5rem)] font-semibold uppercase tracking-widest ${th.muted}`}>Últimas chamadas</p>
        <ol className="grid grid-cols-2 gap-[1.5vw] md:grid-cols-4">
          {history.slice(0, 4).map((c) => (
            <li key={c.id} className={`rounded-xl ${th.card} ${th.light ? `border ${th.cardBorder}` : ""} px-[1.5vw] py-[1.5vh]`}>
              <p className="truncate text-[clamp(1.1rem,2.2vw,2.5rem)] font-semibold">{c.displayName}</p>
              <p className={`truncate text-[clamp(0.9rem,1.6vw,1.75rem)] ${th.room}`}>
                {c.room ?? "Recepção"} <span className={`${th.muted} tabular-nums`}>· {fmt.format(new Date(c.calledAt))}</span>
              </p>
            </li>
          ))}
        </ol>
      </footer>
      <TvTicker items={ticker} hidden={flash} light={th.light} />
      {flash && current && <FocusOverlay call={current} th={th} />}
    </div>
  );
}

type TvTheme = ReturnType<typeof tvTheme>;

/** Cores do painel. Branco (28/11): tema claro inteiro — verde mais escuro (emerald-700) para
 * manter contraste de longe. Escuros: com arte/paisagem os cartões viram vidro fosco. */
function tvTheme(bg: TvBackground) {
  if (isLightTvBackground(bg)) {
    return {
      light: true,
      root: "bg-slate-50 text-slate-900 [color-scheme:light]",
      card: "bg-white shadow-sm",
      cardBorder: "border-slate-200",
      flashCard: "border-emerald-600 bg-emerald-50",
      label: "text-slate-500",
      muted: "text-slate-500",
      sub: "text-slate-600",
      room: "text-emerald-700",
      clock: "text-slate-700",
      icon: "text-slate-400 hover:text-slate-900",
      divider: "border-slate-200",
      overlay: "bg-white",
      overlayName: "text-slate-950",
      overlayRoom: "text-emerald-700",
      overlaySub: "text-slate-600",
      brandText: "text-emerald-700",
    };
  }
  return {
    light: false,
    root: "bg-slate-950 text-white [color-scheme:dark]",
    card: bg === "LISO" ? "bg-slate-900" : "bg-slate-900/75 backdrop-blur-md",
    cardBorder: "border-slate-800",
    flashCard: "border-emerald-400 bg-emerald-500/15",
    label: "text-slate-400",
    muted: "text-slate-500",
    sub: "text-slate-300",
    room: "text-emerald-400",
    clock: "text-slate-300",
    icon: "text-slate-500 hover:text-white",
    divider: "border-slate-800",
    overlay: "bg-slate-950",
    overlayName: "text-white",
    overlayRoom: "text-emerald-400",
    overlaySub: "text-slate-200",
    brandText: "text-emerald-400",
  };
}

/** Modo foco da chamada (28/11): fundo sólido por cima de tudo (vídeo, fundo animado, letreiro,
 * histórico somem), só o nome e o consultório em verde, o maior possível. Segue o tema: no Branco
 * a tela continua clara (sem escurão na sala). */
function FocusOverlay({ call, th }: { call: TvCall; th: TvTheme }) {
  return (
    <div className={`fixed inset-0 z-50 flex flex-col items-center justify-center ${th.overlay} px-[4vw] text-center motion-safe:animate-[tv-focus-in_350ms_ease-out]`} role="alert">
      <style>{`@keyframes tv-focus-in{from{opacity:0;transform:scale(.98)}to{opacity:1;transform:none}}`}</style>
      <p className={`text-[clamp(1.25rem,2.6vw,3rem)] font-semibold uppercase tracking-[0.25em] ${th.label}`}>
        {call.attempt > 1 ? `Chamando de novo · ${call.attempt}ª vez` : "Chamando"}
      </p>
      <p className={`mt-[3vh] text-[clamp(3.5rem,12vw,14rem)] font-bold leading-[0.95] tracking-tight ${th.overlayName}`}>{call.displayName}</p>
      <p className={`mt-[5vh] text-[clamp(2.5rem,7vw,8rem)] font-bold leading-none ${th.overlayRoom}`}>{call.room ?? "Recepção"}</p>
      {call.doctor && <p className={`mt-[2.5vh] text-[clamp(1.25rem,3vw,3.5rem)] ${th.overlaySub}`}>{call.doctor}</p>}
    </div>
  );
}

/** Logo da clínica (no escuro, numa placa branca — logo escura some no fundo escuro; no Branco,
 * direto na tela) ou, sem logo, o nome. */
function ClinicBrand({ th, clinicName, logoUrl, size }: { th: TvTheme; clinicName: string; logoUrl: string | null; size: "md" | "lg" }) {
  const [failed, setFailed] = useState(false);
  if (!logoUrl || failed) {
    return <p className={`${size === "lg" ? "text-[clamp(1rem,2vw,2rem)]" : "text-[clamp(1rem,1.8vw,2rem)]"} font-semibold ${th.brandText}`}>{clinicName}</p>;
  }
  return (
    <div className={th.light ? "py-[0.8vh]" : "rounded-[0.8vw] bg-white px-[1vw] py-[0.8vh] shadow-lg"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoUrl} alt={clinicName} onError={() => setFailed(true)} className={`${size === "lg" ? "h-[7vh]" : "h-[6vh]"} w-auto max-w-[28vw] object-contain`} />
    </div>
  );
}

function OfflineTag({ th }: { th: TvTheme }) {
  return (
    <p role="status" className={`inline-flex items-center gap-2 text-[clamp(0.8rem,1.2vw,1.4rem)] font-medium ${th.sub}`}>
      <WifiOff className="h-[1.2em] w-[1.2em]" aria-hidden /> Sem conexão. Tentando de novo…
    </p>
  );
}

/** Recado da clínica: ocupa uma faixa própria, sem cobrir chamada, histórico nem vídeo. */
function AlertBanner({ text, light }: { text: string; light: boolean }) {
  return (
    <div role="status" className={`mx-[2vw] mb-[2vh] flex items-center gap-[1.5vw] rounded-[1.2vw] border-2 px-[2vw] py-[2vh] ${light ? "border-amber-500 bg-amber-50 text-amber-950" : "border-amber-400 bg-amber-950 text-amber-50"}`}>
      <Megaphone className={`h-[clamp(2rem,3.5vw,4rem)] w-[clamp(2rem,3.5vw,4rem)] shrink-0 ${light ? "text-amber-700" : "text-amber-400"}`} aria-hidden />
      <p className="min-w-0 break-words text-[clamp(1.4rem,2.8vw,3.5rem)] font-semibold leading-tight">{text}</p>
    </div>
  );
}

function Header({ th, clinicName, logoUrl, soundOn, onUnlock, now, offline }: { th: TvTheme; clinicName: string; logoUrl: string | null; soundOn: boolean; onUnlock: () => void; now: Date; offline: boolean }) {
  return (
    <header className="flex items-center justify-between px-[2vw] py-[1.5vh]">
      <ClinicBrand th={th} clinicName={clinicName} logoUrl={logoUrl} size="md" />
      <div className="flex items-center gap-4">
        {offline && <OfflineTag th={th} />}
        {!soundOn && (
          <button type="button" onClick={onUnlock} className="inline-flex animate-pulse items-center gap-2 rounded-xl bg-amber-500 px-5 py-3 text-lg font-bold text-slate-950">
            <Volume2 className="h-6 w-6" aria-hidden /> Toque para ativar o som
          </button>
        )}
        <button type="button" onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})} className={`rounded-lg p-2 ${th.icon}`} aria-label="Tela cheia">
          <Maximize className="h-6 w-6" />
        </button>
        <p className={`text-[clamp(1.25rem,2.6vw,3rem)] font-semibold tabular-nums ${th.clock}`}>{fmt.format(now)}</p>
      </div>
    </header>
  );
}
