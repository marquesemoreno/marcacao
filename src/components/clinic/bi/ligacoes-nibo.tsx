"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

type Item = { chave: string; nome: string; contas: number; ligada: string | null; sugestao: string | null; erro?: string | null };
type Props = {
  /** Prefixo dos ids dos campos. */
  id: string;
  titulo: string;
  ajuda: string;
  itens: Item[];
  opcoes: { valor: string; rotulo: string }[];
  bloqueado: boolean;
  salvar: (mudancas: { nome: string; valor: string }[]) => Promise<{ ok: true } | { ok: false; error: string }>;
  aoSalvar: () => void;
};

/** Liga cada nome do Nibo (categoria ou banco) a um cadastro daqui; a sugestão só vale depois de salva. */
export function LigacoesNibo({ id, titulo, ajuda, itens, opcoes, bloqueado, salvar: gravar, aoSalvar }: Props) {
  const [pending, start] = useTransition();
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const faltam = itens.filter((c) => !c.ligada);
  const valor = (c: Item) => escolhas[c.chave] ?? c.ligada ?? c.sugestao ?? "";
  const mudancas = itens.filter((c) => valor(c) && valor(c) !== c.ligada);

  function salvar() {
    start(async () => {
      const r = await gravar(mudancas.map((c) => ({ nome: c.nome, valor: valor(c) })));
      if (!r.ok) return void toast.error(r.error);
      toast.success("Ligações salvas. Valem também para as próximas importações.");
      aoSalvar();
    });
  }

  return (
    <details open={faltam.length > 0} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
      <summary className="cursor-pointer text-sm font-semibold">
        {titulo}
        {faltam.length > 0 ? ` · ${faltam.length} sem ligação` : " · tudo ligado"}
      </summary>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{ajuda} O que aparece como sugestão só vale depois de salvar.</p>
      <ul className="mt-2 max-h-80 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
        {[...faltam, ...itens.filter((c) => c.ligada)].map((c) => (
          <li key={c.chave} className="flex flex-col gap-1 py-2 xl:flex-row xl:items-center xl:gap-3">
            <label htmlFor={`nibo-${id}-${c.chave}`} className="min-w-0 flex-1 text-sm">
              {c.nome}{" "}
              <span className="text-xs text-slate-500">
                {c.contas} {c.contas === 1 ? "conta" : "contas"}
                {!c.ligada && c.sugestao && !escolhas[c.chave] && " · sugestão"}
              </span>
              {c.erro && <span className="block text-xs text-rose-700 dark:text-rose-400">{c.erro}</span>}
            </label>
            <select
              id={`nibo-${id}-${c.chave}`}
              value={valor(c)}
              disabled={pending || bloqueado}
              onChange={(e) => setEscolhas((a) => ({ ...a, [c.chave]: e.target.value }))}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm xl:w-72 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">Escolha a conta…</option>
              {opcoes.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.rotulo}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <button type="button" onClick={salvar} disabled={pending || bloqueado || !mudancas.length} className="mt-2 inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
        Salvar {mudancas.length} {mudancas.length === 1 ? "ligação" : "ligações"}
      </button>
    </details>
  );
}
