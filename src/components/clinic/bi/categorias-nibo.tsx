"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { salvarCategoriasNibo, type conferirImportacaoNibo } from "@/actions/fin-importar-nibo";

type Conferencia = Awaited<ReturnType<typeof conferirImportacaoNibo>>;

/** Liga cada categoria do Nibo a uma conta do plano; a sugestão só vale depois de salva. */
export function CategoriasNibo({ natureza, entidadeId, conf, bloqueado, aoSalvar }: { natureza: "PAGAR" | "RECEBER"; entidadeId?: string; conf: Conferencia; bloqueado: boolean; aoSalvar: () => void }) {
  const [pending, start] = useTransition();
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const faltam = conf.categorias.filter((c) => !c.planoCodigo);
  const valor = (c: Conferencia["categorias"][number]) => escolhas[c.chave] ?? c.planoCodigo ?? c.sugestao ?? "";
  const mudancas = conf.categorias.filter((c) => valor(c) && valor(c) !== c.planoCodigo);

  function salvar() {
    start(async () => {
      const r = await salvarCategoriasNibo(natureza, mudancas.map((c) => ({ nome: c.nome, planoCodigo: valor(c) })), entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Categorias ligadas. Valem também para as próximas importações.");
      aoSalvar();
    });
  }

  return (
    <details open={faltam.length > 0} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
      <summary className="cursor-pointer text-sm font-semibold">
        Categorias do Nibo{faltam.length > 0 ? ` · ${faltam.length} sem conta do plano` : " · todas ligadas"}
      </summary>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Confira a conta do plano de cada categoria. O que aparece como sugestão só vale depois de salvar.</p>
      <ul className="mt-2 max-h-80 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
        {[...faltam, ...conf.categorias.filter((c) => c.planoCodigo)].map((c) => (
          <li key={c.chave} className="flex flex-col gap-1 py-2 xl:flex-row xl:items-center xl:gap-3">
            <label htmlFor={`nibo-${natureza}-${c.chave}`} className="min-w-0 flex-1 text-sm">
              {c.nome}{" "}
              <span className="text-xs text-slate-500">
                {c.contas} {c.contas === 1 ? "conta" : "contas"}
                {!c.planoCodigo && c.sugestao && !escolhas[c.chave] && " · sugestão"}
              </span>
            </label>
            <select
              id={`nibo-${natureza}-${c.chave}`}
              value={valor(c)}
              disabled={pending || bloqueado}
              onChange={(e) => setEscolhas((a) => ({ ...a, [c.chave]: e.target.value }))}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm xl:w-72 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">Escolha a conta…</option>
              {conf.opcoes.map((o) => (
                <option key={o.codigo} value={o.codigo}>
                  {o.codigo} {o.nome}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <button type="button" onClick={salvar} disabled={pending || bloqueado || !mudancas.length} className="mt-2 inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
        Salvar {mudancas.length} {mudancas.length === 1 ? "categoria" : "categorias"}
      </button>
    </details>
  );
}
