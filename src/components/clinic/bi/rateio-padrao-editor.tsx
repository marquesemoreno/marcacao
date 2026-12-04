"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { removerRateioPadrao, salvarRateioPadrao, type RateiosPadraoData } from "@/actions/fin-rateio-padrao";
import { BP, MAX_LINHAS_PADRAO, lerPct, pctTxt } from "@/lib/fin/rateio";
import { formatBRL } from "@/lib/fin/money";
import { biCard as card } from "./shared";

type Linha = { centroCustoId: string; txt: string };
type Form = { contaId: string; novo: boolean; linhas: Linha[] };

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const selo = "rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200";
const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";

/** Cadastros › Rateio padrão por conta: ao escolher a conta numa conta a pagar, as linhas vêm prontas. */
export function RateioPadraoEditor({ dados, entidadeId }: { dados: RateiosPadraoData; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);
  const caminho = new Map(dados.centros.map((c) => [c.id, c.caminho]));
  const comPadrao = new Set(dados.padroes.map((p) => p.contaId));

  const rodar = (acao: () => Promise<{ ok: boolean; error?: string }>, sucesso: string) =>
    start(async () => {
      const r = await acao();
      if (!r.ok) return void toast.error(r.error ?? "Não foi possível salvar.");
      toast.success(sucesso);
      setF(null);
      router.refresh();
    });

  const bps = f?.linhas.map((l) => lerPct(l.txt)) ?? [];
  const soma = bps.reduce<number>((s, b) => s + (b ?? 0), 0);
  const muda = (i: number, p: Partial<Linha>) => f && setF({ ...f, linhas: f.linhas.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const salvar = () => {
    if (!f) return;
    if (bps.some((b) => b == null)) return void toast.error("Percentual no formato 70 ou 33,33.");
    rodar(() => salvarRateioPadrao({ contaId: f.contaId, linhas: f.linhas.map((l, i) => ({ centroCustoId: l.centroCustoId, bp: bps[i]! })) }, entidadeId), "Rateio padrão salvo.");
  };

  const formulario = (f: Form) => (
    <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      {f.novo && (
        <label className="grid gap-1 text-xs">
          Conta
          <select value={f.contaId} onChange={(e) => setF({ ...f, contaId: e.target.value })} className={`${campo} w-80`}>
            <option value="">Escolha a conta…</option>
            {dados.contas
              .filter((c) => !comPadrao.has(c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
          </select>
        </label>
      )}
      {f.linhas.map((l, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select aria-label={`Centro de custo, linha ${i + 1}`} value={l.centroCustoId} onChange={(e) => muda(i, { centroCustoId: e.target.value })} className={`${campo} w-64`}>
            <option value="">Centro de custo…</option>
            {dados.centros.map((c) => (
              <option key={c.id} value={c.id}>
                {c.caminho}
              </option>
            ))}
          </select>
          <input aria-label={`Percentual, linha ${i + 1}`} value={l.txt} onChange={(e) => muda(i, { txt: e.target.value })} inputMode="decimal" className={`${campo} w-20 text-right`} />
          <span className="text-sm">%</span>
          {f.linhas.length > 1 && (
            <button type="button" className={link} onClick={() => setF({ ...f, linhas: f.linhas.filter((_, k) => k !== i) })}>
              Tirar
            </button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {f.linhas.length < MAX_LINHAS_PADRAO && (
          <button type="button" className={link} onClick={() => setF({ ...f, linhas: [...f.linhas, { centroCustoId: "", txt: "" }] })}>
            + linha
          </button>
        )}
        <span className={`text-xs ${soma === BP ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500"}`}>Soma: {pctTxt(soma)}% de 100%</span>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={salvar} disabled={pending || !f.contaId} className={botao}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Salvar
        </button>
        <button type="button" onClick={() => setF(null)} className={link}>
          Cancelar
        </button>
      </div>
    </div>
  );

  return (
    <section className={card} aria-labelledby="rateio-padrao-titulo" id="rateio-padrao">
      <h3 id="rateio-padrao-titulo" className="text-base font-semibold">
        Rateio padrão por conta
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Ex.: energia 70% Filial Centro e 30% Filial Sul. Ao escolher a conta numa conta a pagar, as linhas vêm prontas; dá para mudar ali mesmo.
      </p>
      {!dados.podeEditar && <p className="mt-1 text-xs text-slate-500">{SEM_PERMISSAO}</p>}

      {dados.padroes.length === 0 && <p className="mt-3 text-sm text-slate-500">Nenhuma conta com rateio padrão.</p>}
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {dados.padroes.map((p) => (
          <li key={p.contaId} className="py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm">
                <span className="font-medium">{p.conta}</span>
                {p.quebrado && <span className={`${selo} ml-2`}>precisa ajuste</span>}
                <span className="block text-xs text-slate-500">
                  {p.linhas.map((l) => `${(l.centroCustoId && caminho.get(l.centroCustoId)) ?? (l.centroCustoId ? "centro desativado" : "sem centro")} ${l.bp != null ? `${pctTxt(l.bp)}%` : formatBRL(l.valor ?? 0)}`).join(" · ")}
                </span>
              </div>
              {dados.podeEditar && (
                <span className="inline-flex gap-3">
                  <button
                    type="button"
                    className={link}
                    onClick={() => {
                      // Linha em R$, sem centro ou com centro desativado fica de fora: o padrão salvo pela tela é só em %.
                      const linhas = p.linhas.filter((l) => l.bp != null && l.centroCustoId && caminho.has(l.centroCustoId)).map((l) => ({ centroCustoId: l.centroCustoId!, txt: pctTxt(l.bp!) }));
                      setF({ contaId: p.contaId, novo: false, linhas: linhas.length ? linhas : [{ centroCustoId: "", txt: "100" }] });
                    }}
                  >
                    Editar
                  </button>
                  <button type="button" className={link} disabled={pending} onClick={() => rodar(() => removerRateioPadrao(p.contaId, entidadeId), "Rateio padrão removido.")}>
                    Remover
                  </button>
                </span>
              )}
            </div>
            {f && !f.novo && f.contaId === p.contaId && formulario(f)}
          </li>
        ))}
      </ul>
      {dados.podeEditar &&
        (f?.novo ? (
          formulario(f)
        ) : (
          <button type="button" className={`${link} mt-2`} onClick={() => setF({ contaId: "", novo: true, linhas: [{ centroCustoId: "", txt: "100" }] })}>
            + Rateio padrão
          </button>
        ))}
    </section>
  );
}
