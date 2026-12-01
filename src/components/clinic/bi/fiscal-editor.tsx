"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { saveFichasFiscais, type FichaInput, type LinhaFiscal } from "@/actions/fin-fiscal";
import { formatCurrency } from "@/lib/format";

type Opcoes = { nbs: { codigo: string; descricao: string }[]; itensPorNbs: Record<string, string[]>; cclassPorNbs: Record<string, string[]> };
type Rascunho = { nbs: string; itemLc116: string; cclasstrib: string; origem: "TABELA" | "ANALISTA" };

const campo =
  "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const NIVEL = {
  ERRO: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  RISCO: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  ALERTA: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
} as const;

const inicial = (l: LinhaFiscal): Rascunho =>
  l.salvo
    ? { nbs: l.salvo.nbs ?? "", itemLc116: l.salvo.itemLc116 ?? "", cclasstrib: l.salvo.cclasstrib ?? "", origem: "ANALISTA" }
    : { nbs: "", itemLc116: "", cclasstrib: "", origem: "TABELA" };

/** Ficha fiscal por procedimento. A sugestão só preenche; vale o que for salvo — e salvar é
 * conferir (fica o nome de quem conferiu e a data). */
export function FiscalEditor({ linhas, opcoes, entidadeId }: { linhas: LinhaFiscal[]; opcoes: Opcoes; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Record<string, Rascunho>>(() => Object.fromEntries(linhas.map((l) => [l.clinicProcedureId, inicial(l)])));
  const descricao = useMemo(() => new Map(opcoes.nbs.map((n) => [n.codigo, n.descricao])), [opcoes.nbs]);

  const mudou = (l: LinhaFiscal) => {
    const d = draft[l.clinicProcedureId];
    const s = l.salvo;
    return !!d.nbs && (!s || d.nbs !== (s.nbs ?? "") || d.itemLc116 !== (s.itemLc116 ?? "") || d.cclasstrib !== (s.cclasstrib ?? ""));
  };
  const alterados = linhas.filter(mudou);
  const semFicha = linhas.filter((l) => !l.salvo && !draft[l.clinicProcedureId].nbs);
  const comSugestao = semFicha.filter((l) => l.sugestao);

  const set = (id: string, patch: Partial<Rascunho>) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch, origem: "ANALISTA" } }));
  const usarSugestoes = () =>
    setDraft((d) => {
      const next = { ...d };
      for (const l of comSugestao) next[l.clinicProcedureId] = { nbs: l.sugestao!.nbs, itemLc116: l.sugestao!.itemLc116, cclasstrib: l.sugestao!.cclasstrib, origem: "TABELA" };
      return next;
    });

  const salvar = () =>
    start(async () => {
      const incompleto = alterados.find((l) => {
        const d = draft[l.clinicProcedureId];
        return !d.itemLc116 || !d.cclasstrib;
      });
      if (incompleto) {
        toast.error(`Complete a ficha de "${incompleto.nome}" (item do ISS e cClassTrib).`);
        return;
      }
      const payload: FichaInput[] = alterados.map((l) => {
        const d = draft[l.clinicProcedureId];
        return { clinicProcedureId: l.clinicProcedureId, nbs: d.nbs, itemLc116: d.itemLc116, cclasstrib: d.cclasstrib, sugeridoPor: d.origem };
      });
      const res = await saveFichasFiscais(payload, entidadeId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Ficha fiscal conferida (${res.saved} serviço${res.saved === 1 ? "" : "s"}).`);
      router.refresh();
    });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {semFicha.length === 0 ? "Todos os serviços têm ficha." : `${semFicha.length} serviço(s) sem ficha fiscal.`}
        </p>
        <div className="flex gap-2">
          {comSugestao.length > 0 && (
            <button
              type="button"
              onClick={usarSugestoes}
              className="h-9 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Usar {comSugestao.length} sugest{comSugestao.length === 1 ? "ão" : "ões"}
            </button>
          )}
          <button
            type="button"
            onClick={salvar}
            disabled={pending || alterados.length === 0}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Salvar e marcar conferido{alterados.length > 0 ? ` (${alterados.length})` : ""}
          </button>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[56rem] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
              <th className="py-2 pr-3 font-medium">Serviço</th>
              <th className="py-2 pr-3 font-medium">NBS</th>
              <th className="py-2 pr-3 font-medium">Item do ISS</th>
              <th className="py-2 pr-3 font-medium">cClassTrib</th>
              <th className="py-2 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const d = draft[l.clinicProcedureId];
              const itens = [...new Set([...(opcoes.itensPorNbs[d.nbs] ?? []), d.itemLc116].filter(Boolean))].sort();
              const lista = `cc-${l.clinicProcedureId}`;
              return (
                <tr key={l.clinicProcedureId} className="border-b border-slate-100 align-top dark:border-slate-800">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{l.nome}</div>
                    <div className="text-xs text-slate-500">{[l.tuss && `TUSS ${l.tuss}`, l.precoCentavos > 0 && formatCurrency(l.precoCentavos / 100)].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      aria-label={`NBS de ${l.nome}`}
                      value={d.nbs}
                      onChange={(e) => {
                        const nbs = e.target.value;
                        const its = opcoes.itensPorNbs[nbs] ?? [];
                        const ccs = opcoes.cclassPorNbs[nbs] ?? [];
                        set(l.clinicProcedureId, { nbs, itemLc116: its.length === 1 ? its[0] : "", cclasstrib: ccs.length === 1 ? ccs[0] : "" });
                      }}
                      className={`${campo} w-64`}
                    >
                      <option value="">—</option>
                      {opcoes.nbs.map((n) => (
                        <option key={n.codigo} value={n.codigo}>
                          {n.codigo} · {n.descricao.slice(0, 48)}
                        </option>
                      ))}
                      {d.nbs && !descricao.has(d.nbs) && <option value={d.nbs}>{d.nbs}</option>}
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <select aria-label={`Item do ISS de ${l.nome}`} value={d.itemLc116} onChange={(e) => set(l.clinicProcedureId, { itemLc116: e.target.value })} className={`${campo} w-24`}>
                      <option value="">—</option>
                      {itens.map((i) => (
                        <option key={i} value={i}>
                          {i}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <input
                      aria-label={`cClassTrib de ${l.nome}`}
                      list={lista}
                      inputMode="numeric"
                      maxLength={6}
                      value={d.cclasstrib}
                      onChange={(e) => set(l.clinicProcedureId, { cclasstrib: e.target.value.replace(/\D/g, "") })}
                      className={`${campo} w-24 font-mono`}
                    />
                    <datalist id={lista}>
                      {(opcoes.cclassPorNbs[d.nbs] ?? []).map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </td>
                  <td className="py-2 text-xs">
                    <Situacao linha={l} alterado={mudou(l)} />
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

function Situacao({ linha: l, alterado }: { linha: LinhaFiscal; alterado: boolean }) {
  if (alterado) return <span className="text-slate-500">Alterado — salve para conferir.</span>;
  if (!l.salvo)
    return l.sugestao ? (
      <span className="text-slate-600 dark:text-slate-400">
        Sugestão: {l.sugestao.nbs} / {l.sugestao.itemLc116} / {l.sugestao.cclasstrib}
        <span className="block text-slate-400">{l.sugestao.motivo}</span>
      </span>
    ) : (
      <span className="text-slate-500">Sem sugestão: escolha a NBS.</span>
    );
  if (l.achados.length === 0)
    return <span className="font-medium text-emerald-700 dark:text-emerald-400">✓ Conferido{l.salvo.conferidoEm ? ` em ${l.salvo.conferidoEm.slice(0, 10).split("-").reverse().join("/")}` : ""}</span>;
  return (
    <ul className="space-y-1">
      {l.achados.map((a) => (
        <li key={a.regra} className={`rounded-md px-2 py-1 ${NIVEL[a.nivel]}`}>
          {a.texto}
          {a.impactoCentavos ? ` ${formatCurrency(a.impactoCentavos / 100)} a cada R$ 1.000 faturados.` : ""}
        </li>
      ))}
    </ul>
  );
}
