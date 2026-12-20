"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HelpCircle, Loader2 } from "lucide-react";
import { identificarEspera } from "@/actions/fin-conciliacao";
import { haQuanto, type PendenciaEspera } from "@/lib/fin/conta-espera";
import { formatBRL } from "@/lib/fin/money";
import { pedirTexto } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

type Espera = { contaId: string | null; itens: PendenciaEspera[]; saldoCentavos: number; maisAntigoDias: number | null };
type Parcela = { id: string; vencimento: string; faltaCentavos: number; natureza: "PAGAR" | "RECEBER"; rotulo: string };

const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const campo = "h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** Conciliação › Banco a identificar: o que entrou ou saiu sem dono, até alguém dizer de quem é. */
export function ContaEspera({ espera, parcelas, podeConciliar, entidadeId }: { espera: Espera; parcelas: Parcela[]; podeConciliar: boolean; entidadeId?: string }) {
  if (!espera.itens.length) return null;
  return (
    <section className={`${card} ring-1 ring-amber-300 dark:ring-amber-700/50`} aria-labelledby="conc-espera">
      <h2 id="conc-espera" className="flex items-center gap-2 text-base font-semibold">
        <HelpCircle className="h-4 w-4 text-amber-600" aria-hidden /> Banco a identificar ({espera.itens.length})
      </h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Valores do extrato sem dono. Ficam aqui, fora da conciliação, e entram como pendência no fechamento até serem identificados.
        {espera.maisAntigoDias != null && espera.maisAntigoDias > 7 && ` O mais antigo está há ${espera.maisAntigoDias} dias.`}
      </p>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {espera.itens.map((p) => (
          <ItemEspera key={p.id} p={p} parcelas={parcelas} podeConciliar={podeConciliar} entidadeId={entidadeId} />
        ))}
      </ul>
    </section>
  );
}

function ItemEspera({ p, parcelas, podeConciliar, entidadeId }: { p: PendenciaEspera; parcelas: Parcela[]; podeConciliar: boolean; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [escolha, setEscolha] = useState("");
  const saida = p.sentido === "SAIDA";
  const op = parcelas.filter((x) => x.natureza === (saida ? "PAGAR" : "RECEBER") && x.faltaCentavos >= p.valorCentavos).sort((a, b) => a.faltaCentavos - b.faltaCentavos);
  const feito = (r: { ok: true } | { ok: false; error: string }) => {
    if (!r.ok) return void toast.error(r.error);
    toast.success("Identificado.");
    router.refresh();
  };
  const pagar = () => start(async () => feito(await identificarEspera(p.id, { tipo: "CONTA", parcelaId: escolha }, entidadeId)));
  const ajuste = () =>
    start(async () => {
      const descricao = await pedirTexto({ titulo: saida ? "O que foi essa saída?" : "O que foi essa entrada?", texto: `${brDate(p.data)} · ${formatBRL(saida ? -p.valorCentavos : p.valorCentavos)}`, campo: "Descrição", inicial: p.descricao ?? "", acao: "Identificar" });
      if (!descricao) return;
      feito(await identificarEspera(p.id, { tipo: "AJUSTE", descricao }, entidadeId));
    });
  return (
    <li className="grid gap-2 py-3 md:grid-cols-[6rem_1fr_8rem_minmax(16rem,1.2fr)] md:items-start">
      <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">{brDate(p.data)}</span>
      <span className="text-sm">
        {p.descricao ?? "—"}
        <span className="block text-xs text-slate-500">
          {saida ? "saiu do banco" : "entrou no banco"} · {haQuanto(p.dias)}
        </span>
      </span>
      <span className={`text-sm font-semibold tabular-nums md:text-right ${saida ? "text-rose-700 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}`} data-valor>
        {formatBRL(saida ? -p.valorCentavos : p.valorCentavos)}
      </span>
      {podeConciliar && (
        <div className="flex flex-wrap items-center gap-2">
          {op.length > 0 && (
            <>
              <select aria-label={saida ? "Era o pagamento da conta" : "Era o recebimento da conta"} className={`${campo} max-w-[15rem]`} value={escolha} onChange={(e) => setEscolha(e.target.value)}>
                <option value="">Era a conta…</option>
                {op.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.rotulo} · falta {formatBRL(x.faltaCentavos)}
                  </option>
                ))}
              </select>
              <button type="button" className={link} disabled={pending || !escolha} onClick={pagar}>
                {saida ? "Pagar com este valor" : "Receber com este valor"}
              </button>
            </>
          )}
          <button type="button" className={link} disabled={pending} onClick={ajuste}>
            Lançar como ajuste
          </button>
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
        </div>
      )}
    </li>
  );
}
