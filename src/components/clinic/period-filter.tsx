"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PERIOD_KEYS, parsePeriodKey, periodLabels, type PeriodKey } from "@/lib/report-period";

const SHORT: Record<PeriodKey, string> = { "7": "7 dias", "30": "30 dias", "90": "90 dias", mes: "Este mês", "mes-anterior": "Mês passado" };

/** Seletor de período do relatório em pílulas — janelas móveis e mês-calendário (`?periodo=`;
 * `?days=` antigo continua valendo). A pílula muda na hora; os dados chegam em seguida. */
export function PeriodFilter({ basePath }: { basePath: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const current = parsePeriodKey(searchParams.get("periodo") ?? undefined, searchParams.get("days") ?? undefined);
  const [selected, setSelected] = useState(current);
  const [isPending, startTransition] = useTransition();
  useEffect(() => setSelected(current), [current]);

  function updatePeriod(value: PeriodKey) {
    if (value === selected) return;
    setSelected(value);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("days");
    params.set("periodo", value);
    startTransition(() => router.push(`${basePath}?${params.toString()}`));
  }

  return (
    <div
      role="group"
      aria-label="Período do relatório"
      aria-busy={isPending}
      className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-white p-1 shadow-[0_0_0_1px_var(--surface-border)] dark:bg-white/5"
    >
      {PERIOD_KEYS.map((key) => {
        const active = key === selected;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            title={periodLabels(key).short}
            onClick={() => updatePeriod(key)}
            className={`h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-semibold tabular-nums transition-colors duration-200 ease-out motion-reduce:transition-none ${
              active
                ? "bg-forest text-white shadow-sm dark:bg-emerald-500 dark:text-forest-900"
                : "text-slate-600 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            }`}
          >
            {SHORT[key]}
          </button>
        );
      })}
    </div>
  );
}
