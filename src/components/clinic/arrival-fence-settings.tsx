"use client";

import { useState, useTransition } from "react";
import { Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { saveArrivalFence } from "@/actions/queue-ticket";
import { boundedInt } from "@/lib/tv-media";
import { errorMessage } from "@/lib/error-message";
import { input, panel, SavedTick, useSavedFlash } from "./tv-ui";

const MAX_ACCURACY_M = 300;

type Fence = { lat: number | null; lng: number | null; radiusM: number };

/** Ponto da clínica pro QR do celular: a gestão salva estando NA clínica. */
export function ArrivalFenceSettings({ initial }: { initial: Fence }) {
  const [fence, setFence] = useState(initial);
  const [radius, setRadius] = useState(String(initial.radiusM));
  const [locating, setLocating] = useState(false);
  const [pending, start] = useTransition();
  const [tick, flash] = useSavedFlash();
  const save = (next: Fence, ok?: string) =>
    start(async () => {
      try {
        setFence(await saveArrivalFence(next));
        if (ok) toast.success(ok);
        else flash("radius");
      } catch (e) {
        toast.error(errorMessage(e, "Não deu certo."));
      }
    });

  const useHere = () => {
    if (!navigator.geolocation) return toast.error("Este navegador não dá a localização.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        // Computador sem GPS costuma achar a posição pela internet, com erro de quilômetros:
        // salvar isso barraria o paciente que está no balcão.
        if (p.coords.accuracy > MAX_ACCURACY_M) {
          toast.error(`Localização imprecisa (±${Math.round(p.coords.accuracy)} m) — não salvei. Abra esta tela no celular, perto da recepção, e tente de novo.`, { duration: 10_000 });
          return;
        }
        save({ lat: p.coords.latitude, lng: p.coords.longitude, radiusM: boundedInt(radius, 50, 1000) ?? fence.radiusM }, "Ponto da clínica salvo");
      },
      () => {
        setLocating(false);
        toast.error("Não deu pra pegar a localização. Libere a localização para este site.");
      },
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  };

  const has = fence.lat !== null && fence.lng !== null;
  return (
    <section className={panel} aria-labelledby="fence">
      <h3 id="fence" className="flex items-center gap-2 text-sm font-semibold">
        <MapPin className="h-4 w-4 text-emerald-600" aria-hidden /> Confirmar que o paciente está na clínica
      </h3>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        Com o ponto salvo, quem lê o QR Code da recepção precisa liberar a localização e estar perto da clínica para pegar senha. O totem físico não pede. Salve pelo celular, estando na recepção (computador costuma errar a localização).
      </p>
      <p className="mt-3 text-sm">
        {has ? (
          <>
            Ponto salvo ·{" "}
            <a className="text-emerald-700 underline dark:text-emerald-300" href={`https://www.google.com/maps?q=${fence.lat},${fence.lng}`} target="_blank" rel="noopener noreferrer">
              ver no mapa
            </a>
          </>
        ) : (
          <span className="text-amber-700 dark:text-amber-300">Sem ponto salvo — o QR Code funciona de qualquer lugar.</span>
        )}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 text-sm">
          Raio
          <input
            type="number"
            min={50}
            max={1000}
            step={10}
            value={radius}
            onChange={(e) => setRadius(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={() => {
              // Vazio volta ao salvo; fora de 50–1000 encaixa no limite (o que aparece é o que vale).
              const v = boundedInt(radius, 50, 1000) ?? fence.radiusM;
              setRadius(String(v));
              if (has && v !== fence.radiusM) save({ ...fence, radiusM: v });
            }}
            className={`${input} w-24 px-2`}
            aria-describedby="fence-radius-hint"
          />
          m
        </label>
        <SavedTick show={tick === "radius"} busy={pending && !locating} />
        <button
          type="button"
          disabled={locating || pending}
          onClick={useHere}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {(locating || pending) && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Usar minha localização atual
        </button>
        {has && (
          <button type="button" disabled={pending} onClick={() => save({ lat: null, lng: null, radiusM: fence.radiusM }, "Trava desligada")} className="h-9 rounded-lg px-3 text-sm text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40">
            Desligar trava
          </button>
        )}
      </div>
      <p id="fence-radius-hint" className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {has ? "O raio salva sozinho quando você sai do campo." : "O raio vale quando você salvar a localização."}
      </p>
    </section>
  );
}
