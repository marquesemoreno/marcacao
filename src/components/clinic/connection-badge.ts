import type { ConnectionState } from "@/lib/connections";

/** Selo de situação das telas de Conexões (cartões e rastreamento). */
export const BADGE: Record<ConnectionState, { text: string; className: string }> = {
  ok: { text: "Funcionando", className: "bg-emerald-600/10 text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300" },
  atencao: { text: "Atenção", className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  erro: { text: "Com erro", className: "bg-red-600/10 text-red-700 dark:text-red-300" },
  desligado: { text: "Desligado", className: "bg-slate-500/10 text-slate-600 dark:text-slate-400" },
};
