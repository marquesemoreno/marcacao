import { BADGE } from "@/components/clinic/connection-badge";
import type { TrackingHealthItem } from "@/lib/tracking-health";

/** Bloco "Rastreamento" de Configurações › Conexões: últimos 30 dias, só contagens. */
export function TrackingHealthList({ items }: { items: TrackingHealthItem[] }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Rastreamento</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">Se dá para saber de onde vêm os pacientes — últimos 30 dias.</p>
      </div>
      <ul className="space-y-3">
        {items.map((i) => {
          const badge = BADGE[i.state];
          return (
            <li key={i.key} className="glass-surface !rounded-3xl p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{i.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>{i.state === "desligado" ? "Sem dado" : badge.text}</span>
                <span className="ml-auto text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{i.value}</span>
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{i.hint}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
