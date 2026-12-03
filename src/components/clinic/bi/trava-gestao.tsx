"use client";

import { useState, useTransition } from "react";
import { setTravaGestao } from "@/actions/fin-trava-gestao";

/** Página do cliente no /bpo: liberar ou travar o cadastro da gestão da clínica. */
export function TravaGestao({ entidadeId, travada, podeMudar }: { entidadeId: string; travada: boolean; podeMudar: boolean }) {
  const [liberada, setLiberada] = useState(!travada);
  const [erro, setErro] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="text-sm">
      <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={liberada}
          disabled={!podeMudar || pending}
          onChange={(e) => {
            const v = e.target.checked;
            setErro(null);
            start(async () => {
              const r = await setTravaGestao(entidadeId, !v);
              if (r.ok) setLiberada(v);
              else setErro(r.error);
            });
          }}
        />
        A gestão da clínica pode cadastrar no Balanço, na Precificação, o regime tributário e o plano de contas
      </label>
      {!podeMudar && <p className="text-xs text-slate-500">Só o sócio do escritório muda esta chave.</p>}
      {erro && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{erro}</p>}
    </div>
  );
}
