"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRegimeTributario } from "@/actions/fin-cadastros";
import { REGIMES_TRIBUTARIOS, ROTULO_REGIME } from "@/lib/fin/cadastros";
import { biCard as card } from "./shared";

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** Cadastros › Regime tributário da empresa. Salva ao escolher. */
export function RegimeTributario({ regime, podeEditar, entidadeId }: { regime: string | null; podeEditar: boolean; entidadeId?: string }) {
  const [valor, setValor] = useState(regime ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <section className={card} aria-labelledby="regime-titulo">
      <h3 id="regime-titulo" className="text-base font-semibold">
        Regime tributário
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Define o cálculo de IRPJ/CSLL na DRE e a conferência das notas fiscais. Confirme com o contador.
      </p>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-700 dark:text-slate-300">Regime</span>
        <select
          value={valor}
          disabled={!podeEditar || pending}
          className={campo}
          onChange={(e) => {
            const anterior = valor;
            const novo = e.target.value;
            setValor(novo);
            setMsg(null);
            start(async () => {
              const r = await saveRegimeTributario(novo || null, entidadeId);
              if (r.ok) {
                setMsg({ ok: true, texto: "Salvo." });
                router.refresh();
              } else {
                setValor(anterior);
                setMsg({ ok: false, texto: r.error });
              }
            });
          }}
        >
          <option value="">Não informado</option>
          {REGIMES_TRIBUTARIOS.map((r) => (
            <option key={r} value={r}>
              {ROTULO_REGIME[r]}
            </option>
          ))}
        </select>
        {msg && (
          <span role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
            {msg.texto}
          </span>
        )}
      </label>
      {!podeEditar && <p className="mt-2 text-xs text-slate-500">O escritório do BPO cuida deste cadastro para a sua clínica.</p>}
    </section>
  );
}
