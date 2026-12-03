"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveAccountMapping } from "@/actions/fin-dre";
import type { AccountToClassify } from "@/lib/fin/account-mapping";
import { parentCode, type ChartAccount } from "@/lib/fin/chart-of-accounts";
import { formatCurrency } from "@/lib/format";

const select =
  "h-9 w-full max-w-[22rem] rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** Contas folha do plano da empresa agrupadas pela conta de cima (raiz ou subgrupo, como 4.2
 * Ocupação), para o <select>. Raiz que é folha (6, 8) fica no próprio grupo. */
const gruposDo = (plano: ChartAccount[]) =>
  plano
    .filter((c) => !c.aceitaLancamento || parentCode(c.codigo) === null)
    .map((root) => ({
      root,
      leaves: plano.filter((c) => c.aceitaLancamento && (c.codigo === root.codigo || parentCode(c.codigo) === root.codigo)),
    }))
    .filter((g) => g.leaves.length > 0);

/** Classificação das contas do sistema da clínica no plano padrão. A sugestão só preenche;
 * vale o que a gestão salva. */
export function AccountMappingEditor({ contas, plano, entidadeId }: { contas: AccountToClassify[]; plano: ChartAccount[]; entidadeId?: string }) {
  const GROUPS = useMemo(() => gruposDo(plano), [plano]);
  const NAME = useMemo(() => new Map(plano.map((c) => [c.codigo, c.nome])), [plano]);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(contas.map((c) => [c.contaId, c.salvo ?? ""])));

  const changed = useMemo(() => contas.filter((c) => (draft[c.contaId] ?? "") !== (c.salvo ?? "")), [contas, draft]);
  const semClassificacao = contas.filter((c) => !draft[c.contaId]).length;
  const comSugestao = contas.filter((c) => !draft[c.contaId] && c.sugestao).length;

  const useSuggestions = () =>
    setDraft((d) => {
      const next = { ...d };
      for (const c of contas) if (!next[c.contaId] && c.sugestao) next[c.contaId] = c.sugestao;
      return next;
    });

  const save = () =>
    start(async () => {
      const res = await saveAccountMapping(changed.map((c) => ({ contaId: c.contaId, contaNome: c.contaNome, planoCodigo: draft[c.contaId] || null })), entidadeId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Classificação salva (${res.saved} conta${res.saved === 1 ? "" : "s"}).`);
      router.refresh();
    });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {semClassificacao === 0 ? "Todas as contas do mês estão classificadas." : `${semClassificacao} conta(s) sem classificação.`}
        </p>
        <div className="flex gap-2">
          {comSugestao > 0 && (
            <button
              type="button"
              onClick={useSuggestions}
              className="h-9 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Usar sugestões ({comSugestao})
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={pending || changed.length === 0}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Salvar{changed.length > 0 ? ` (${changed.length})` : ""}
          </button>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
              <th scope="col" className="py-2 font-medium">Conta no sistema da clínica</th>
              <th scope="col" className="py-2 text-right font-medium">No mês</th>
              <th scope="col" className="py-2 pl-4 font-medium">Conta no plano padrão</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {contas.map((c) => {
              const value = draft[c.contaId] ?? "";
              const isSuggestionApplied = value !== "" && value === c.sugestao && value !== (c.salvo ?? "");
              return (
                <tr key={c.contaId}>
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                    {c.contaNome}{" "}
                    <span className={`text-xs ${c.tipo === "R" ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>
                      {c.tipo === "R" ? "receita" : "despesa"}
                    </span>
                  </th>
                  <td className="py-1.5 text-right tabular-nums">{formatCurrency(c.centavos / 100)}</td>
                  <td className="py-1.5 pl-4">
                    <select
                      aria-label={`Conta do plano padrão para ${c.contaNome}`}
                      className={select}
                      value={value}
                      onChange={(e) => setDraft((d) => ({ ...d, [c.contaId]: e.target.value }))}
                    >
                      <option value="">— sem classificação —</option>
                      {GROUPS.map(({ root, leaves }) => (
                        <optgroup key={root.codigo} label={`${root.codigo} ${root.nome}`}>
                          {leaves.map((l) => (
                            <option key={l.codigo} value={l.codigo}>
                              {l.codigo} {l.nome}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {!value && c.sugestao && (
                      <span className="mt-0.5 block text-xs text-slate-500">
                        Sugestão: {c.sugestao} {NAME.get(c.sugestao)}
                      </span>
                    )}
                    {isSuggestionApplied && <span className="mt-0.5 block text-xs text-slate-500">Sugestão aplicada, falta salvar</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
