"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

/** Estilo único das seções da tela TV da sala de espera (DESIGN.md: cartão sem borda, verde da marca). */
export const panel = "surface-card p-5";
export const input =
  "h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40";

/** Regra da tela: campo de texto ou número salva sozinho ao sair dele e mostra "Salvo" na própria linha. */
export function useSavedFlash() {
  const [key, setKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = (k: string) => {
    clearTimeout(timer.current);
    setKey(k);
    timer.current = setTimeout(() => setKey(null), 2500);
  };
  return [key, flash] as const;
}

export function SavedTick({ show }: { show: boolean }) {
  return (
    <span role="status" className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700 transition-opacity dark:text-emerald-300 ${show ? "opacity-100" : "opacity-0"}`}>
      {show && (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden /> Salvo
        </>
      )}
    </span>
  );
}
