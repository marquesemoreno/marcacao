"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Repeat } from "lucide-react";
import { pararRecorrencia } from "@/actions/fin-titulos";
import type { Serie } from "@/lib/fin/recorrencia";
import { formatBRL } from "@/lib/fin/money";
import { confirmar } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

/** Contas a pagar › Recorrentes: cada série "repetir todo mês até…", com o que falta e o botão de parar. */
export function Recorrentes({ series, podeParar, entidadeId }: { series: Serie[]; podeParar: boolean; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!series.length) return null;
  const parar = (s: Serie) =>
    start(async () => {
      if (!(await confirmar({ titulo: `Parar a repetição de "${s.descricao}"?`, texto: `${s.paraParar.length} conta(s) futura(s) sem pagamento serão canceladas.`, acao: "Parar repetição", perigo: true }))) return;
      const r = await pararRecorrencia(s.serieId, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.canceladas} conta(s) cancelada(s).`);
      router.refresh();
    });
  return (
    <section className={card} aria-labelledby="recorrentes-titulo">
      <h3 id="recorrentes-titulo" className="flex items-center gap-2 text-base font-semibold">
        <Repeat className="h-4 w-4" aria-hidden /> Recorrentes
      </h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Contas lançadas com “repetir todo mês”. Cada mês é uma conta própria, com aprovação e pagamento.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
              <th className="py-2 pr-3 font-medium">Conta</th>
              <th className="py-2 pr-3 text-right font-medium">Valor/mês</th>
              <th className="py-2 pr-3 font-medium">Período</th>
              <th className="py-2 pr-3 font-medium">Pagas</th>
              <th className="py-2 pr-3 font-medium">Próximo vencimento</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.serieId} className="border-b border-slate-100 dark:border-slate-800">
                <td className="py-2 pr-3">
                  <div className="font-medium">{s.descricao}</div>
                  {s.contraparte && <div className="text-xs text-slate-500">{s.contraparte}</div>}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums" data-valor>
                  {formatBRL(s.valorCentavos)}
                </td>
                <td className="py-2 pr-3 text-xs tabular-nums">
                  {brDate(s.primeiroVencimento)} a {brDate(s.ultimoVencimento)}
                </td>
                <td className="py-2 pr-3 tabular-nums">
                  {s.pagas} de {s.total}
                </td>
                <td className="py-2 pr-3 tabular-nums">{s.proximoVencimento ? brDate(s.proximoVencimento) : "—"}</td>
                <td className="py-2 text-right">
                  {podeParar && s.paraParar.length > 0 && (
                    <button type="button" disabled={pending} onClick={() => parar(s)} className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline disabled:opacity-40 dark:text-rose-400">
                      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                      Parar repetição
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
