"use client";

import { errorMessage } from "@/lib/error-message";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { findClinicOnGoogle, loadGooglePresence, saveClinicGooglePlace, type GooglePresenceSetup } from "@/actions/google-presence";
import type { PlaceCandidate, Presence, PresencePlace } from "@/lib/google-places";

const fmt = (p: PresencePlace) =>
  p.rating === null ? "sem nota" : `${p.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★`;

const input =
  "h-9 w-full rounded-full border border-slate-200 bg-white/80 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100";

const outlineButton = "h-9 rounded-full border border-slate-300 px-4 text-sm font-medium disabled:opacity-60 dark:border-white/20";

/** Crédito exigido pelo Google junto dos dados: texto, cores e fonte são os da política da
 * Places API (não traduzir, não quebrar linha, 12 a 16 px). */
function GoogleMapsCredit() {
  return (
    <p translate="no" className="mt-2 whitespace-nowrap text-xs font-normal tracking-normal text-[#5E5E5E] dark:text-white" style={{ fontFamily: "Roboto, Arial, sans-serif" }}>
      Google Maps
    </p>
  );
}

/** Presença no Google: nota e avaliações da clínica × 3 vizinhas (src/lib/google-places.ts).
 * A leitura só acontece no clique e não fica guardada. */
export function GooglePresenceCard({ setup }: { setup: GooglePresenceSetup }) {
  const router = useRouter();
  const configured = setup.searchTerm !== null;
  const [editing, setEditing] = useState(!configured);
  const [query, setQuery] = useState(setup.suggestedQuery);
  const [term, setTerm] = useState(setup.searchTerm ?? "");
  const [candidates, setCandidates] = useState<PlaceCandidate[] | null>(null);
  const [presence, setPresence] = useState<(Presence & { summary: string }) | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      try {
        const result = await fn();
        if (!result.ok) toast.error(result.error);
      } catch (error) {
        toast.error(errorMessage(error, "Não deu certo. Tente de novo."));
      }
    });

  const load = () =>
    run(async () => {
      const result = await loadGooglePresence();
      if (result.ok) setPresence(result);
      return result;
    });

  const search = () =>
    run(async () => {
      const result = await findClinicOnGoogle(query);
      if (result.ok) setCandidates(result.candidates);
      return result;
    });

  const choose = (placeId: string) =>
    run(async () => {
      const result = await saveClinicGooglePlace({ placeId, searchTerm: term });
      if (result.ok) {
        toast.success("Clínica marcada no Google.");
        setEditing(false);
        setCandidates(null);
        setPresence(null);
        router.refresh();
      }
      return result;
    });

  return (
    <section className="glass-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Presença no Google</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Nota e número de avaliações da clínica comparados com 3 vizinhas da mesma especialidade.
          </p>
        </div>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Trocar clínica ou especialidade
          </button>
        )}
      </div>

      {!editing && (
        <button type="button" disabled={pending} onClick={load} className={`mt-3 ${outlineButton}`}>
          {pending ? "Consultando…" : presence ? "Consultar de novo" : "Ver no Google"}
        </button>
      )}

      {presence && !editing && (
        <>
          <p className="mt-3 text-sm">{presence.summary}</p>
          <ul className="mt-3 divide-y divide-slate-200 text-sm dark:divide-white/10">
            {[presence.own, ...presence.neighbors].map((p, i) => (
              <li key={p.placeId} className="flex items-center justify-between gap-3 py-2">
                {p.mapsUrl ? (
                  <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer" className={`min-w-0 truncate hover:underline ${i === 0 ? "font-semibold" : ""}`}>
                    {i === 0 ? `${p.name} (sua clínica)` : p.name}
                  </a>
                ) : (
                  <span className={`min-w-0 truncate ${i === 0 ? "font-semibold" : ""}`}>{i === 0 ? `${p.name} (sua clínica)` : p.name}</span>
                )}
                <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">
                  {fmt(p)} · {p.reviewCount} {p.reviewCount === 1 ? "avaliação" : "avaliações"}
                </span>
              </li>
            ))}
          </ul>
          <GoogleMapsCredit />
        </>
      )}

      {editing && (
        <div className="mt-3 space-y-3">
          <input className={input} value={term} onChange={(e) => setTerm(e.target.value)} maxLength={60} aria-label="Especialidade para comparar" placeholder="Especialidade para comparar (ex.: urologista)" />
          <div className="flex flex-wrap gap-2">
            <input className={`${input} flex-1`} value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} aria-label="Nome da clínica e cidade" placeholder="Nome da clínica e cidade" />
            <button type="button" disabled={pending} onClick={search} className={outlineButton}>
              Procurar no Google
            </button>
          </div>
          {candidates && candidates.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">Nada encontrado. Tente outro nome.</p>}
          {candidates && candidates.length > 0 && (
            <div>
              <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
                {candidates.map((c) => (
                  <li key={c.placeId} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="font-medium">{c.name}</span>
                      <span className="block truncate text-xs text-slate-500">{c.address}</span>
                    </span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => choose(c.placeId)}
                      className="h-8 shrink-0 rounded-full bg-emerald-600 px-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      É esta
                    </button>
                  </li>
                ))}
              </ul>
              <GoogleMapsCredit />
            </div>
          )}
          {configured && (
            <button type="button" onClick={() => setEditing(false)} className="text-sm text-slate-600 hover:underline dark:text-slate-400">
              Cancelar
            </button>
          )}
        </div>
      )}
    </section>
  );
}
