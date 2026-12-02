"use client";

import { useState } from "react";
import { ShieldCheck, ShieldAlert } from "lucide-react";
import { ROTULO_ACHADO, type Achado, type TipoAchado } from "@/lib/fin/auditoria";
import { formatBRL } from "@/lib/fin/money";
import { biCard as card, brDate } from "./shared";

type Item = Achado & { descricao: string; contraparte: string | null; valorCentavos: number; vencimento: string | null };

const TOM = {
  ALTA: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  MEDIA: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  BAIXA: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
};

/** Contas a pagar › Auditoria: a lista do que corrigir antes de fechar o mês. */
export function AuditoriaLancamentos({ achados, contagem }: { achados: Item[]; contagem: Partial<Record<TipoAchado, number>> }) {
  const [filtro, setFiltro] = useState<TipoAchado | "">("");
  const [aberto, setAberto] = useState(false);
  if (!achados.length)
    return (
      <section className={`${card} flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300`}>
        <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden /> Auditoria dos lançamentos: nada a corrigir.
      </section>
    );
  const lista = achados.filter((a) => !filtro || a.tipo === filtro);
  const mostrar = aberto ? lista : lista.slice(0, 8);
  return (
    <section className={card} aria-labelledby="auditoria-titulo">
      <h3 id="auditoria-titulo" className="flex items-center gap-2 text-base font-semibold">
        <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden /> Auditoria dos lançamentos ({achados.length})
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">O que está errado ou esquecido nas contas a pagar. Corrija antes de fechar o mês.</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo de achado">
        <Chip ativo={filtro === ""} onClick={() => setFiltro("")}>
          Todos ({achados.length})
        </Chip>
        {(Object.keys(ROTULO_ACHADO) as TipoAchado[])
          .filter((k) => contagem[k])
          .map((k) => (
            <Chip key={k} ativo={filtro === k} onClick={() => setFiltro(k)}>
              {ROTULO_ACHADO[k]} ({contagem[k]})
            </Chip>
          ))}
      </div>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {mostrar.map((a) => (
          <li key={`${a.tituloId}-${a.tipo}`} className="grid gap-1 py-2 text-sm md:grid-cols-[10rem_1fr_7rem] md:items-start md:gap-3">
            <span>
              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${TOM[a.gravidade]}`}>{ROTULO_ACHADO[a.tipo]}</span>
            </span>
            <span>
              <span className="font-medium">{a.descricao}</span>
              <span className="text-xs text-slate-500">
                {a.contraparte && ` · ${a.contraparte}`}
                {a.vencimento && ` · vence ${brDate(a.vencimento)}`}
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-400" data-valor={a.tipo === "VALOR_FORA_DA_MEDIA" || undefined}>{a.texto}</span>
            </span>
            <span className="tabular-nums md:text-right" data-valor>
              {formatBRL(a.valorCentavos)}
            </span>
          </li>
        ))}
      </ul>
      {lista.length > mostrar.length && (
        <button type="button" className="mt-2 text-xs font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={() => setAberto(true)}>
          Ver todos ({lista.length})
        </button>
      )}
    </section>
  );
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium ${ativo ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}
    >
      {children}
    </button>
  );
}
