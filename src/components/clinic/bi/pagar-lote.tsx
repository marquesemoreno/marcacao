"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, X } from "lucide-react";
import { registrarBaixas, type BaixaItem } from "@/actions/fin-conciliacao";
import { formatBRL, toCentavos } from "@/lib/fin/money";

type Item = { id: string; parcelaId: string; descricao: string; contraparte: string | null; faltaCentavos: number };

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const reaisTxt = (c: number) => formatBRL(c).replace(/^R\$\s?/, "");

/** "1.234,56" → centavos; vazio = 0; null se inválido. */
function ler(s: string): number | null {
  if (!s.trim()) return 0;
  try {
    const c = toCentavos(s);
    return c >= 0 ? c : null;
  } catch {
    return null;
  }
}

/** Pagar em lote (B4, como no Nibo): cada conta com o próprio valor; conta bancária e data em comum.
 * Desconto abate a dívida; juros e multa são pagos a mais e não abatem. */
export function PagarLote({
  itens,
  contas,
  entidadeId,
  fechar,
  tirar,
  contaInicial,
  receber,
}: {
  itens: Item[];
  contas: { id: string; apelido: string }[];
  entidadeId?: string;
  fechar: () => void;
  tirar: (id: string) => void;
  /** Conta já escolhida (a que paga a fatura do cartão, 2d). */
  contaInicial?: string;
  /** Contas a receber (2e-2): o mesmo lote, o dinheiro entra. */
  receber?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [contaId, setContaId] = useState(contaInicial && contas.some((c) => c.id === contaInicial) ? contaInicial : (contas[0]?.id ?? ""));
  const [data, setData] = useState(hoje());
  const [valores, setValores] = useState<Record<string, { pago: string; desconto: string; acrescimo: string }>>({});
  const v = (it: Item) => valores[it.id] ?? { pago: reaisTxt(it.faltaCentavos), desconto: "", acrescimo: "" };
  const mudar = (id: string, k: "pago" | "desconto" | "acrescimo", txt: string, it: Item) => setValores((s) => ({ ...s, [id]: { ...v(it), [k]: txt } }));

  const linhas = itens.map((it) => {
    const x = v(it);
    const pago = ler(x.pago);
    const desconto = ler(x.desconto);
    const acrescimo = ler(x.acrescimo);
    const principal = pago !== null && desconto !== null && acrescimo !== null ? pago + desconto - acrescimo : null;
    const erro =
      pago === null || desconto === null || acrescimo === null
        ? "valor inválido"
        : !pago
          ? "informe o valor"
          : principal !== null && principal > it.faltaCentavos
            ? "passa do que falta: ponha a diferença em juros/multa"
            : principal !== null && principal <= 0
              ? "juros/multa maiores que o pago"
              : null;
    const situacao = principal === it.faltaCentavos ? "quita" : principal !== null && principal > 0 && principal < it.faltaCentavos ? `fica faltando ${formatBRL(it.faltaCentavos - principal)}` : "";
    return { it, x, pago: pago ?? 0, desconto: desconto ?? 0, acrescimo: acrescimo ?? 0, erro, situacao };
  });
  const total = linhas.reduce((s, l) => s + l.pago, 0);
  const temErro = linhas.some((l) => l.erro);

  const pagar = () =>
    start(async () => {
      const payload: BaixaItem[] = linhas.map((l) => ({ parcelaId: l.it.parcelaId, pagoCentavos: l.pago, descontoCentavos: l.desconto, jurosCentavos: l.acrescimo }));
      const r = await registrarBaixas(payload, { contaBancariaId: contaId, data }, entidadeId);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.pagas) toast.success(receber ? (r.pagas === 1 ? "Conta recebida." : `${r.pagas} contas recebidas.`) : r.pagas === 1 ? "Conta paga." : `${r.pagas} contas pagas.`);
      for (const e of r.erros) toast.error(e);
      if (!r.erros.length) fechar();
      router.refresh();
    });

  if (!contas.length)
    return (
      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        {receber ? "Para receber, cadastre antes a conta bancária onde o dinheiro entra" : "Para pagar, cadastre antes a conta bancária de onde o dinheiro sai"} (Financeiro › Cadastros).
      </div>
    );

  return (
    <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-white/5" role="region" aria-label={receber ? "Receber contas selecionadas" : "Pagar contas selecionadas"}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
          {receber ? "Entrou na conta" : "Saiu da conta"}
          <select className={`${campo} mt-1 block w-52`} value={contaId} onChange={(e) => setContaId(e.target.value)}>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.apelido}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
          {receber ? "Data do recebimento" : "Data do pagamento"}
          <input type="date" className={`${campo} mt-1 block`} value={data} max={hoje()} onChange={(e) => setData(e.target.value)} />
        </label>
        <button type="button" className="ml-auto text-xs font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={fechar}>
          Cancelar
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="py-1.5 pr-3 font-medium">Conta</th>
              <th className="py-1.5 pr-3 text-right font-medium">Falta</th>
              <th className="py-1.5 pr-3 font-medium">{receber ? "Valor recebido" : "Valor pago"}</th>
              <th className="py-1.5 pr-3 font-medium">Desconto</th>
              <th className="py-1.5 pr-3 font-medium">Juros e multa</th>
              <th className="py-1.5 font-medium" />
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ it, x, erro, situacao }) => (
              <tr key={it.id} className="align-top">
                <td className="py-1.5 pr-3">
                  <div className="font-medium">{it.descricao}</div>
                  <div className={`text-xs ${erro ? "text-rose-700 dark:text-rose-400" : "text-slate-500"}`}>{erro ?? situacao ?? ""}</div>
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{formatBRL(it.faltaCentavos)}</td>
                <td className="py-1.5 pr-3">
                  <input aria-label={`Valor pago de ${it.descricao}`} inputMode="decimal" className={`${campo} w-28`} value={x.pago} onChange={(e) => mudar(it.id, "pago", e.target.value, it)} />
                </td>
                <td className="py-1.5 pr-3">
                  <input aria-label={`Desconto de ${it.descricao}`} inputMode="decimal" placeholder="0,00" className={`${campo} w-24`} value={x.desconto} onChange={(e) => mudar(it.id, "desconto", e.target.value, it)} />
                </td>
                <td className="py-1.5 pr-3">
                  <input aria-label={`Juros e multa de ${it.descricao}`} inputMode="decimal" placeholder="0,00" className={`${campo} w-24`} value={x.acrescimo} onChange={(e) => mudar(it.id, "acrescimo", e.target.value, it)} />
                </td>
                <td className="py-1.5">
                  <button type="button" className="rounded p-1 text-slate-400 hover:text-slate-700" aria-label={`Tirar ${it.descricao} do pagamento`} onClick={() => tirar(it.id)}>
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-slate-600 dark:text-slate-300">
          {receber ? "Total que entra na conta" : "Total que sai da conta"}: <strong className="tabular-nums">{formatBRL(total)}</strong>
        </span>
        <button type="button" disabled={pending || temErro || !contaId} onClick={pagar} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-40">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {receber ? (itens.length === 1 ? "Receber" : `Receber ${itens.length} contas`) : itens.length === 1 ? "Pagar" : `Pagar ${itens.length} contas`}
        </button>
      </div>
    </div>
  );
}
