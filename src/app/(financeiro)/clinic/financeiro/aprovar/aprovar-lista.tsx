"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, X } from "lucide-react";
import { acaoTitulo, aprovarVarios } from "@/actions/fin-titulos";
import { formatBRL } from "@/lib/fin/money";
import { mesMais } from "@/lib/fin/rateio";
import { confirmar, pedirCodigo2fa, pedirTexto } from "@/lib/perguntar";

type Titulo = {
  id: string;
  descricao: string;
  contraparte: string | null;
  documentoNumero: string | null;
  vencimento: string | null;
  forma: string | null;
  valorCentavos: number;
  meses: number;
  competencia: string;
  rateios: { conta: string; centro: string | null; valorCentavos: number }[];
  precisa2fa: boolean;
};

const data = (ymd: string | null) => (ymd ? ymd.split("-").reverse().join("/") : "—");
const mes = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${m}/${y}`;
};

export function AprovarLista({ titulos }: { titulos: Titulo[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const total = titulos.reduce((s, t) => s + t.valorCentavos, 0);

  const aprovar = (t: Titulo) =>
    start(async () => {
      setOcupado(t.id);
      let r = await acaoTitulo(t.id, "aprovar");
      if (!r.ok && r.precisa2fa) {
        const codigo = await pedirCodigo2fa(`"${t.descricao}" está acima do limite de valor e precisa do código.`);
        if (!codigo) return setOcupado(null);
        r = await acaoTitulo(t.id, "aprovar", { codigo2fa: codigo });
      }
      setOcupado(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Aprovado.");
      router.refresh();
    });

  const rejeitar = (t: Titulo) =>
    start(async () => {
      const motivo = await pedirTexto({ titulo: `Rejeitar "${t.descricao}"?`, texto: "A conta volta ao escritório com o motivo.", campo: "Motivo", acao: "Rejeitar", perigo: true });
      if (!motivo) return;
      setOcupado(t.id);
      const r = await acaoTitulo(t.id, "rejeitar", { motivo });
      setOcupado(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Rejeitado; volta ao escritório.");
      router.refresh();
    });

  const aprovarTodos = () =>
    start(async () => {
      if (!(await confirmar({ titulo: `Aprovar ${titulos.length} pagamento(s)?`, texto: `Total: ${formatBRL(total)}.`, acao: "Aprovar todos" }))) return;
      setOcupado("todos");
      let r = await aprovarVarios(titulos.map((t) => t.id));
      if (!r.ok && r.precisa2fa) {
        const codigo = await pedirCodigo2fa("Há pagamento acima do limite de valor, que precisa do código.");
        if (!codigo) return setOcupado(null);
        r = await aprovarVarios(titulos.map((t) => t.id), codigo);
      }
      setOcupado(null);
      if (!r.ok) toast.error(`${r.error}${r.aprovados ? ` (${r.aprovados} aprovado(s) antes do erro)` : ""}`);
      else toast.success(`${r.aprovados} aprovado(s).`);
      router.refresh();
    });

  if (!titulos.length) return <p className="rounded-2xl bg-emerald-50 px-4 py-6 text-center text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">Nada esperando aprovação.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-2xl bg-slate-100 px-4 py-3 dark:bg-white/5">
        <div>
          <div className="text-xs text-slate-500">{titulos.length} para aprovar</div>
          <div className="text-lg font-semibold tabular-nums">{formatBRL(total)}</div>
        </div>
        {titulos.length > 1 && (
          <button type="button" onClick={aprovarTodos} disabled={pending} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40">
            {ocupado === "todos" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            Aprovar todos
          </button>
        )}
      </div>
      <ul className="space-y-3">
        {titulos.map((t) => (
          <li key={t.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-semibold">{t.contraparte ?? t.descricao}</div>
                {t.contraparte && <div className="truncate text-sm text-slate-600 dark:text-slate-400">{t.descricao}</div>}
              </div>
              <div className="text-right text-lg font-semibold tabular-nums">{formatBRL(t.valorCentavos)}</div>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <dt>Vencimento</dt>
              <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{data(t.vencimento)}</dd>
              <dt>Competência</dt>
              <dd className="text-right">{t.meses > 1 ? `${mes(t.competencia)} a ${mes(mesMais(t.competencia, t.meses - 1))} (${t.meses}×)` : mes(t.competencia)}</dd>
              {t.documentoNumero && (
                <>
                  <dt>Documento</dt>
                  <dd className="text-right">{t.documentoNumero}</dd>
                </>
              )}
            </dl>
            {t.rateios.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
                {t.rateios.map((r, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate">
                      {r.conta}
                      {r.centro && ` · ${r.centro}`}
                    </span>
                    <span className="tabular-nums">{formatBRL(r.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            )}
            {t.precisa2fa && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Acima do limite: pede o código do app de verificação.</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => rejeitar(t)} disabled={pending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-rose-300 text-sm font-semibold text-rose-700 disabled:opacity-40 dark:border-rose-800 dark:text-rose-300">
                <X className="h-4 w-4" aria-hidden /> Rejeitar
              </button>
              <button type="button" onClick={() => aprovar(t)} disabled={pending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-semibold text-white disabled:opacity-40">
                {ocupado === t.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />} Aprovar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
