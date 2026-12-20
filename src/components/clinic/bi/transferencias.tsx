"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRight, Loader2 } from "lucide-react";
import { estornarTransferencia, transferir, transferirDaLinha } from "@/actions/fin-transferencia";
import type { ConciliacaoData } from "@/actions/fin-conciliacao";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { pedirTexto } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

type Dados = Extract<ConciliacaoData, { ok: true; vazio: false }>["transferencias"];

const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const campo = "mt-1 block h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const rotulo = "text-xs font-medium text-slate-600 dark:text-slate-400";
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Conciliação › Transferências entre contas: lançar (banco → caixinha, por exemplo) e estornar. */
export function Transferencias({ dados, contaId, entidadeId }: { dados: Dados; contaId: string; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aberto, setAberto] = useState(false);
  const vazio = { de: dados.contas.some((c) => c.id === contaId) ? contaId : "", para: "", valor: "", data: hoje(), observacao: "" };
  const [f, setF] = useState(vazio);
  const mudar = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  if (!dados.itens.length && (!dados.podeLancar || dados.contas.length < 2)) return null;

  const salvar = () =>
    start(async () => {
      let valorCentavos: number;
      try {
        valorCentavos = toCentavos(f.valor);
      } catch {
        return void toast.error("Valor inválido. Use o formato 1.234,56.");
      }
      const r = await transferir({ deContaId: f.de, paraContaId: f.para, valorCentavos, data: f.data, observacao: f.observacao }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Transferência lançada nas duas contas.");
      setAberto(false);
      router.refresh();
    });

  const estornar = (t: Dados["itens"][number]) =>
    start(async () => {
      const motivo = await pedirTexto({ titulo: "Estornar a transferência?", texto: `${t.de} → ${t.para}, ${formatBRL(t.valorCentavos)}. O valor volta nas duas contas.`, campo: "Motivo", acao: "Estornar" });
      if (!motivo) return;
      const r = await estornarTransferencia(t.id, motivo, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Transferência estornada nas duas contas.");
      router.refresh();
    });

  const opcoes = (fora: string) =>
    dados.contas
      .filter((c) => c.id !== fora)
      .map((c) => (
        <option key={c.id} value={c.id}>
          {c.apelido}
        </option>
      ));

  return (
    <section className={card} aria-labelledby="conc-transferencias">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="conc-transferencias" className="flex items-center gap-2 text-base font-semibold">
          <ArrowLeftRight className="h-4 w-4 text-slate-500" aria-hidden /> Transferências entre contas
        </h2>
        {dados.podeLancar && dados.contas.length > 1 && !aberto && (
          <button
            type="button"
            className={botao}
            onClick={() => {
              setF(vazio);
              setAberto(true);
            }}
          >
            Nova transferência
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Dinheiro que só muda de conta, como do banco para o caixinha. Não entra na DRE nem no caixa do mês.</p>

      {aberto && (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault();
            salvar();
          }}
        >
          <label className={rotulo}>
            De
            <select required className={campo} value={f.de} onChange={(e) => setF({ ...f, de: e.target.value, para: f.para === e.target.value ? "" : f.para })}>
              <option value="">Escolha…</option>
              {opcoes("")}
            </select>
          </label>
          <label className={rotulo}>
            Para
            <select required className={campo} value={f.para} onChange={mudar("para")}>
              <option value="">Escolha…</option>
              {opcoes(f.de)}
            </select>
          </label>
          <label className={rotulo}>
            Valor (R$)
            <input required inputMode="decimal" placeholder="0,00" className={campo} value={f.valor} onChange={mudar("valor")} />
          </label>
          <label className={rotulo}>
            Data
            <input required type="date" max={hoje()} className={campo} value={f.data} onChange={mudar("data")} />
          </label>
          <label className={rotulo}>
            Observação
            <input maxLength={150} placeholder="Opcional" className={campo} value={f.observacao} onChange={mudar("observacao")} />
          </label>
          <div className="flex items-center gap-4 sm:col-span-2 lg:col-span-5">
            <button type="submit" className={botao} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Transferir
            </button>
            <button type="button" className={link} disabled={pending} onClick={() => setAberto(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {dados.itens.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Últimas transferências ({dados.itens.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {dados.itens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="tabular-nums text-slate-600 dark:text-slate-300">{brDate(t.data)}</span>
                <span className="min-w-0 flex-1">
                  {t.de} → {t.para}
                  {t.observacao && <span className="block text-xs text-slate-500">{t.observacao}</span>}
                </span>
                <span className={`font-semibold tabular-nums ${t.estornada ? "text-slate-500 line-through" : ""}`} data-valor>
                  {formatBRL(t.valorCentavos)}
                </span>
                {t.estornada ? (
                  <span className="text-xs text-slate-500">estornada</span>
                ) : t.conciliada ? (
                  <span className="text-xs text-slate-500">conciliada</span>
                ) : (
                  dados.podeEstornar && (
                    <button type="button" className={link} disabled={pending} onClick={() => estornar(t)}>
                      Estornar
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Na linha do extrato: para qual conta foi (saída) ou de qual veio (entrada). Lança e já concilia. */
export function TransferenciaDaLinha({ linha, contas, entidadeId, fechar }: { linha: { id: string; valorCentavos: number }; contas: Dados["contas"]; entidadeId?: string; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [contaId, setConta] = useState(contas.length === 1 ? contas[0].id : "");
  const salvar = () =>
    start(async () => {
      const r = await transferirDaLinha(linha.id, contaId, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Transferência lançada e linha conciliada.");
      fechar();
      router.refresh();
    });
  return (
    <form
      className="space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-white/5"
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <label className={rotulo}>
        {linha.valorCentavos < 0 ? "Para qual conta foi?" : "De qual conta veio?"}
        <select required className={campo} value={contaId} onChange={(e) => setConta(e.target.value)}>
          <option value="">Escolha…</option>
          {contas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.apelido}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-slate-500 dark:text-slate-400">No extrato da outra conta, o outro lado aparece como sugestão.</p>
      <div className="flex items-center gap-4">
        <button type="submit" className={botao} disabled={pending || !contaId}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Lançar transferência
        </button>
        <button type="button" className={link} disabled={pending} onClick={fechar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
