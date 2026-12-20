"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { removerProcedimento, salvarProcedimento, type getPrecificacao } from "@/actions/fin-precificacao";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { confirmar } from "@/lib/perguntar";
import { biCard as card, monthLabel } from "./shared";

type Dados = Extract<Awaited<ReturnType<typeof getPrecificacao>>, { ok: true }>;
type Proc = Dados["procedimentos"][number];
type Form = { id?: string; nome: string; duracao: string; insumos: string; repassePct: string; repasseFixo: string; alvo: string; precos: { tabela: string; valor: string }[] };

const campo = "h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const secundario = "inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const tom = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "");
const vazio = (): Form => ({ nome: "", duracao: "30", insumos: "", repassePct: "", repasseFixo: "", alvo: "20", precos: [{ tabela: "Particular", valor: "" }] });
const num = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;

/** Lista de procedimentos com a conta de cada preço e o preço mínimo para a margem-alvo. */
export function PrecificacaoEditor({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);
  const b = dados.base;

  const salvar = () =>
    start(async () => {
      if (!f) return;
      let insumos: number, repasseFixo: number;
      const precos: { tabela: string; precoCentavos: number }[] = [];
      try {
        insumos = toCentavos(f.insumos || "0");
        repasseFixo = toCentavos(f.repasseFixo || "0");
        for (const p of f.precos) if (p.tabela.trim() && p.valor.trim()) precos.push({ tabela: p.tabela, precoCentavos: toCentavos(p.valor) });
      } catch {
        return void toast.error("Valores em reais no formato 1.234,56.");
      }
      const r = await salvarProcedimento(
        { id: f.id, nome: f.nome, duracaoMin: Number(f.duracao), insumosCentavos: insumos, repasseBp: Math.round(num(f.repassePct) * 100), repasseFixoCentavos: repasseFixo, margemAlvoBp: Math.round(num(f.alvo) * 100), precos },
        entidadeId,
      );
      if (!r.ok) return void toast.error(r.error);
      toast.success(f.id ? "Procedimento atualizado." : "Procedimento criado.");
      setF(null);
      router.refresh();
    });
  const remover = (p: Proc) =>
    start(async () => {
      if (!(await confirmar({ titulo: `Tirar "${p.nome}" da precificação?`, acao: "Tirar", perigo: true }))) return;
      const r = await removerProcedimento(p.id, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  const editar = (p: Proc) =>
    setF({
      id: p.id,
      nome: p.nome,
      duracao: String(p.duracaoMin),
      insumos: p.insumosCentavos ? reais(p.insumosCentavos) : "",
      repassePct: p.repasseBp ? String(p.repasseBp / 100).replace(".", ",") : "",
      repasseFixo: p.repasseFixoCentavos ? reais(p.repasseFixoCentavos) : "",
      alvo: String(p.margemAlvoBp / 100).replace(".", ","),
      precos: p.precos.length ? p.precos.map((x) => ({ tabela: x.tabela, valor: reais(x.precoCentavos) })) : [{ tabela: "Particular", valor: "" }],
    });

  return (
    <div className="space-y-5">
      <section className={card} aria-labelledby="preco-base">
        <h3 id="preco-base" className="font-semibold">
          De onde vêm os custos
        </h3>
        {b ? (
          <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Impostos e deduções</dt>
              <dd className="font-semibold tabular-nums">{pct(b.deducoesBp)} do preço</dd>
              <dd className="text-xs text-slate-500">pela DRE de {monthLabel(b.mes)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Custos fixos do mês</dt>
              <dd className="font-semibold tabular-nums">{formatBRL(b.fixosCentavos)}</dd>
              <dd className="text-xs text-slate-500">despesas + financeiro, {monthLabel(b.mes)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Custo do minuto de sala</dt>
              <dd className="font-semibold tabular-nums">{b.custoMinutoCentavos == null ? "—" : formatBRL(Math.round(b.custoMinutoCentavos))}</dd>
              <dd className="text-xs text-slate-500">
                {b.salas} sala(s), {Math.round(b.minutosSala / 60).toLocaleString("pt-BR")} h no mês
              </dd>
            </div>
          </dl>
        ) : null}
        {dados.semBase && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">{dados.semBase}</p>}
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          O custo de sala divide os fixos pelo tempo em que as salas ficam abertas: sala ociosa encarece cada procedimento. Repasse e insumos vêm da ficha de
          cada procedimento.
        </p>
      </section>

      <section className={card} aria-labelledby="preco-lista">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="preco-lista" className="font-semibold">
              Procedimentos
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Quanto sobra de cada preço, por tabela, e o menor preço que dá a margem-alvo.</p>
          </div>
          {dados.podeEditar && !f && (
            <button type="button" className={botao} onClick={() => setF(vazio())}>
              Novo procedimento
            </button>
          )}
        </div>

        {f && (
          <form
            className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5"
            onSubmit={(e) => {
              e.preventDefault();
              salvar();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs text-slate-600 dark:text-slate-400 sm:col-span-3">
                Procedimento
                <input className={`${campo} mt-1`} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ultrassom de próstata" required maxLength={120} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Tempo de sala (min)
                <input className={`${campo} mt-1`} inputMode="numeric" value={f.duracao} onChange={(e) => setF({ ...f, duracao: e.target.value.replace(/\D/g, "") })} required />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Insumos (R$)
                <input className={`${campo} mt-1`} inputMode="decimal" value={f.insumos} onChange={(e) => setF({ ...f, insumos: e.target.value })} placeholder="0,00" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Margem-alvo (%)
                <input className={`${campo} mt-1`} inputMode="decimal" value={f.alvo} onChange={(e) => setF({ ...f, alvo: e.target.value })} />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Repasse ao médico (% do preço)
                <input className={`${campo} mt-1`} inputMode="decimal" value={f.repassePct} onChange={(e) => setF({ ...f, repassePct: e.target.value })} placeholder="0" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Repasse fixo (R$)
                <input className={`${campo} mt-1`} inputMode="decimal" value={f.repasseFixo} onChange={(e) => setF({ ...f, repasseFixo: e.target.value })} placeholder="0,00" />
              </label>
            </div>
            <fieldset>
              <legend className="text-xs text-slate-600 dark:text-slate-400">Preço por tabela</legend>
              <div className="mt-1 space-y-2">
                {f.precos.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <input className={campo} aria-label="Tabela" value={p.tabela} onChange={(e) => setF({ ...f, precos: f.precos.map((x, k) => (k === i ? { ...x, tabela: e.target.value } : x)) })} placeholder="Particular ou nome do convênio" maxLength={60} />
                    <input className={`${campo} max-w-36`} aria-label="Preço em reais" inputMode="decimal" value={p.valor} onChange={(e) => setF({ ...f, precos: f.precos.map((x, k) => (k === i ? { ...x, valor: e.target.value } : x)) })} placeholder="0,00" />
                    <button type="button" className={link} onClick={() => setF({ ...f, precos: f.precos.filter((_, k) => k !== i) })} aria-label={`Tirar a tabela ${p.tabela || i + 1}`}>
                      Tirar
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className={`${link} mt-2`} onClick={() => setF({ ...f, precos: [...f.precos, { tabela: "", valor: "" }] })}>
                + outra tabela
              </button>
            </fieldset>
            <div className="flex gap-2">
              <button type="submit" className={botao} disabled={pending || !f.nome.trim()}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Salvar
              </button>
              <button type="button" className={secundario} onClick={() => setF(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}

        {dados.procedimentos.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nenhum procedimento ainda. Comece pelos que mais aparecem na agenda.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
                  <th scope="col" className="py-2 font-medium">Tabela</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Preço</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Impostos</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Repasse</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Insumos</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Margem contrib.</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Sala</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Sobra</th>
                </tr>
              </thead>
              <tbody>
                {dados.procedimentos.map((p) => (
                  <Fragment key={p.id}>
                    <tr className="border-t border-slate-200 dark:border-slate-700">
                      <th scope="rowgroup" colSpan={8} className="pt-3 pb-1 text-left">
                        <span className="font-semibold">{p.nome}</span>
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {p.duracaoMin} min · insumos {formatBRL(p.insumosCentavos)} · repasse {p.repasseBp ? pct(p.repasseBp) : ""}
                          {p.repasseBp && p.repasseFixoCentavos ? " + " : ""}
                          {p.repasseFixoCentavos ? formatBRL(p.repasseFixoCentavos) : !p.repasseBp ? "nenhum" : ""} · preço mínimo para {pct(p.margemAlvoBp)}:{" "}
                          <strong className="text-slate-700 dark:text-slate-200">{p.precoMinimoCentavos == null ? "impossível com esse repasse" : formatBRL(p.precoMinimoCentavos)}</strong>
                        </span>
                        {dados.podeEditar && (
                          <span className="ml-3 inline-flex gap-3">
                            <button type="button" className={link} disabled={pending} onClick={() => editar(p)}>
                              Editar
                            </button>
                            <button type="button" className={link} disabled={pending} onClick={() => remover(p)}>
                              Tirar
                            </button>
                          </span>
                        )}
                      </th>
                    </tr>
                    {p.precos.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="pb-2 text-xs text-slate-500">
                          Sem preço cadastrado.
                        </td>
                      </tr>
                    ) : (
                      p.precos.map((x) => {
                        const a = x.analise;
                        const abaixo = p.precoMinimoCentavos != null && x.precoCentavos < p.precoMinimoCentavos;
                        return (
                          <tr key={x.tabela} className="text-slate-700 dark:text-slate-300">
                            <td className="py-1.5">
                              {x.tabela}
                              {abaixo && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">abaixo do mínimo</span>}
                            </td>
                            <td className="py-1.5 pl-3 text-right tabular-nums">{formatBRL(a.precoCentavos)}</td>
                            <td className="py-1.5 pl-3 text-right tabular-nums text-slate-500">−{reais(a.deducoesCentavos)}</td>
                            <td className="py-1.5 pl-3 text-right tabular-nums text-slate-500">−{reais(a.repasseCentavos)}</td>
                            <td className="py-1.5 pl-3 text-right tabular-nums text-slate-500">−{reais(a.insumosCentavos)}</td>
                            <td className={`py-1.5 pl-3 text-right tabular-nums ${tom(a.margemContribuicaoCentavos)}`}>{formatBRL(a.margemContribuicaoCentavos)}</td>
                            <td className="py-1.5 pl-3 text-right tabular-nums text-slate-500">{a.custoSalaCentavos == null ? "—" : `−${reais(a.custoSalaCentavos)}`}</td>
                            <td className={`py-1.5 pl-3 text-right font-semibold tabular-nums ${tom(a.resultadoCentavos)}`}>
                              {formatBRL(a.resultadoCentavos)} <span className="text-xs font-normal text-slate-500">({pct(a.margemBp)})</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
