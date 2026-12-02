"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { salvarLimiteIa, type UsoAdminRow } from "@/actions/admin-ai-uso";

const num = (n: number) => n.toLocaleString("pt-BR");
const mil = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : n >= 1_000 ? `${(n / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : num(n));
const SIT: Record<string, { t: string; c: string }> = {
  OK: { t: "dentro", c: "text-emerald-700 dark:text-emerald-400" },
  PERTO: { t: "perto", c: "text-amber-700 dark:text-amber-300" },
  PASSOU: { t: "passou", c: "text-rose-700 dark:text-rose-400" },
};

/** /admin/ia-uso: consumo de IA de cada clínica no mês e o limite (franquia) de cada uma. */
export function AiUsoAdmin({ disponivel, mes, meses, rows }: { disponivel: boolean; mes: string; meses: string[]; rows: UsoAdminRow[] }) {
  const router = useRouter();
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="space-y-6 p-4 sm:p-6 max-w-5xl">
        <div>
          <h1 className="text-xl font-semibold">Consumo de IA</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Tokens usados por clínica no mês, somados pelo portão da IA. O limite é a franquia do plano: avisa a partir de 80% e quando passa, mas não
            bloqueia a IA.
          </p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Mês
            <select name="mes" defaultValue={mes} className="mt-1 block h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900" onChange={(e) => router.push(`/admin/ia-uso?mes=${e.target.value}`)}>
              {meses.map((m) => (
                <option key={m} value={m}>
                  {m.slice(5, 7)}/{m.slice(0, 4)}
                </option>
              ))}
            </select>
          </label>
          <p className="pb-2 text-sm text-slate-600 dark:text-slate-400">Total: {mil(total)} tokens</p>
        </form>
        {!disponivel ? (
          <p className="text-sm text-slate-500">O consumo aparece depois que a atualização do banco (consumo de IA) for aplicada.</p>
        ) : (
          <section className="rounded-2xl bg-white p-4 shadow-xs dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
                    <th scope="col" className="py-2 font-medium">Clínica</th>
                    <th scope="col" className="py-2 pl-4 text-right font-medium">Tokens</th>
                    <th scope="col" className="py-2 pl-4 text-right font-medium">Chamadas</th>
                    <th scope="col" className="py-2 pl-4 font-medium">Quem mais gasta</th>
                    <th scope="col" className="py-2 pl-4 font-medium">Limite do mês</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((r) => (
                    <tr key={r.clinicId} className="align-top">
                      <th scope="row" className="py-2.5 pr-3 text-left font-medium">{r.nome}</th>
                      <td className="py-2.5 pl-4 text-right tabular-nums">{mil(r.tokens)}</td>
                      <td className="py-2.5 pl-4 text-right tabular-nums">{num(r.chamadas)}</td>
                      <td className="py-2.5 pl-4 text-slate-600 dark:text-slate-400">{r.maiorFuncao ?? "—"}</td>
                      <td className="py-2.5 pl-4">
                        <Limite row={r} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Limite({ row }: { row: UsoAdminRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [valor, setValor] = useState(row.limiteTokens ? String(row.limiteTokens) : "");
  const salvar = () =>
    start(async () => {
      const t = valor.replace(/\D/g, "");
      const r = await salvarLimiteIa(row.clinicId, t ? Number(t) : null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(t ? "Limite salvo." : "Limite tirado.");
      router.refresh();
    });
  const sit = row.situacao ? SIT[row.situacao] : null;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <input
          inputMode="numeric"
          aria-label={`Limite de tokens por mês de ${row.nome}`}
          className="h-8 w-36 rounded-lg border border-slate-300 bg-white px-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
          placeholder="sem limite"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
        />
        <button type="button" className="text-xs font-medium text-slate-700 hover:underline disabled:opacity-40 dark:text-slate-200" disabled={pending} onClick={salvar}>
          Salvar
        </button>
      </div>
      {sit && row.pctBp != null && (
        <p className={`text-xs ${sit.c}`}>
          {(row.pctBp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% · {sit.t}
          {row.projecaoTokens != null && <span className="text-slate-500"> · ritmo {mil(row.projecaoTokens)}</span>}
        </p>
      )}
    </div>
  );
}
