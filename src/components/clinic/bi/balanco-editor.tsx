"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { removerBem, removerItemBalanco, salvarBem, salvarItemBalanco, type getBalanco } from "@/actions/fin-balanco";
import { CATEGORIAS_BEM, GRUPOS, type CategoriaBem, type Grupo } from "@/lib/fin/balanco";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { confirmar } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

type Dados = Extract<Awaited<ReturnType<typeof getBalanco>>, { ok: true }>;
type FormBem = { id?: string; descricao: string; categoria: CategoriaBem; aquisicao: string; valor: string; residual: string; vida: string; baixa: string };
type FormItem = { id?: string; grupo: Grupo; descricao: string; valor: string };

const campo = "mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const secundario = "inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const rotulo = "text-xs text-slate-600 dark:text-slate-400";
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tom = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "");
const PONTE = { ok: "", sem: "Sem sistema da clínica ligado: contas a receber e a pagar vêm só do Conecta.", falhou: "O sistema da clínica não respondeu: contas a receber e a pagar dele estão fora deste balanço." };

/** Balanço de hoje (ativo × passivo + PL), bens do imobilizado e linhas informadas à mão. */
export function BalancoEditor({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [fb, setFb] = useState<FormBem | null>(null);
  const [fi, setFi] = useState<FormItem | null>(null);
  const { balanco: b } = dados;

  const rodar = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, msg: string, depois?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return void toast.error(r.error);
      toast.success(msg);
      depois?.();
      router.refresh();
    });
  const centavos = (s: string) => {
    try {
      return toCentavos(s || "0");
    } catch {
      return null;
    }
  };
  const salvarB = () => {
    if (!fb) return;
    const valor = centavos(fb.valor);
    const residual = centavos(fb.residual);
    if (valor == null || residual == null) return void toast.error("Valores em reais no formato 1.234,56.");
    rodar(
      () => salvarBem({ id: fb.id, descricao: fb.descricao, categoria: fb.categoria, aquisicao: fb.aquisicao, valorCentavos: valor, residualCentavos: residual, vidaUtilMeses: Number(fb.vida), baixa: fb.baixa || null }, entidadeId),
      fb.id ? "Bem atualizado." : "Bem cadastrado.",
      () => setFb(null),
    );
  };
  const salvarI = () => {
    if (!fi) return;
    const neg = fi.valor.trim().startsWith("-");
    const v = centavos(fi.valor.replace("-", ""));
    if (v == null) return void toast.error("Valor em reais no formato 1.234,56.");
    rodar(() => salvarItemBalanco({ id: fi.id, grupo: fi.grupo, descricao: fi.descricao, valorCentavos: neg ? -v : v }, entidadeId), "Linha salva.", () => setFi(null));
  };

  const coluna = (grupos: Grupo[], titulo: string, total: number) => (
    <div>
      <h4 className="flex justify-between border-b border-slate-200 pb-1 text-sm font-semibold dark:border-slate-700">
        <span>{titulo}</span>
        <span className="tabular-nums">{formatBRL(total)}</span>
      </h4>
      {grupos.map((g) => (
        <div key={g} className="mt-3">
          <p className="flex justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>{b.grupos[g].rotulo}</span>
            <span className="tabular-nums">{formatBRL(b.grupos[g].totalCentavos)}</span>
          </p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {b.grupos[g].itens.length === 0 && <li className="text-slate-400">—</li>}
            {b.grupos[g].itens.map((i, k) => (
              <li key={k} className="flex justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">{i.rotulo}</span>
                <span className={`tabular-nums ${tom(i.centavos)}`}>{formatBRL(i.centavos)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      <section className={card} aria-labelledby="balanco-titulo">
        <h3 id="balanco-titulo" className="font-semibold">
          Balanço patrimonial em {brDate(dados.hoje)}
        </h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Gerencial: saldo dos bancos no Conecta, o que está em aberto a receber e a pagar, imobilizado depreciado e as linhas informadas abaixo. O
          patrimônio líquido fecha a diferença.
        </p>
        {PONTE[dados.ponte] && <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">{PONTE[dados.ponte]}</p>}
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          {coluna(["AC", "ANC"], "Ativo", b.ativoCentavos)}
          {coluna(["PC", "PNC", "PL"], "Passivo + patrimônio líquido", b.passivoCentavos + b.plCentavos)}
        </div>
        {b.plCentavos < 0 && <p className="mt-3 text-sm font-medium text-rose-700 dark:text-rose-400">Passivo a descoberto: a empresa deve mais do que tem.</p>}
      </section>

      <section className={card} aria-labelledby="bens-titulo">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="bens-titulo" className="font-semibold">
              Imobilizado
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Depreciação linear a partir do mês seguinte à compra, até o valor residual. Depreciação deste mês: {formatBRL(dados.depreciacaoMesCentavos)}.
            </p>
          </div>
          {dados.podeEditar && !fb && (
            <button type="button" className={botao} onClick={() => setFb({ descricao: "", categoria: "EQUIPAMENTO_MEDICO", aquisicao: dados.hoje, valor: "", residual: "", vida: "120", baixa: "" })}>
              Novo bem
            </button>
          )}
        </div>
        {fb && (
          <form
            className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5"
            onSubmit={(e) => {
              e.preventDefault();
              salvarB();
            }}
          >
            <label className={`${rotulo} sm:col-span-2`}>
              Bem
              <input className={campo} value={fb.descricao} onChange={(e) => setFb({ ...fb, descricao: e.target.value })} placeholder="Aparelho de ultrassom" required maxLength={150} />
            </label>
            <label className={`${rotulo} sm:col-span-2`}>
              Categoria
              <select className={campo} value={fb.categoria} onChange={(e) => { const c = e.target.value as CategoriaBem; setFb({ ...fb, categoria: c, vida: String(CATEGORIAS_BEM[c].vidaUtilMeses) }); }}>
                {(Object.keys(CATEGORIAS_BEM) as CategoriaBem[]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORIAS_BEM[c].rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label className={rotulo}>
              Comprado em
              <input type="date" className={campo} value={fb.aquisicao} onChange={(e) => setFb({ ...fb, aquisicao: e.target.value })} required />
            </label>
            <label className={rotulo}>
              Valor (R$)
              <input className={campo} inputMode="decimal" value={fb.valor} onChange={(e) => setFb({ ...fb, valor: e.target.value })} placeholder="0,00" required />
            </label>
            <label className={rotulo}>
              Valor residual (R$)
              <input className={campo} inputMode="decimal" value={fb.residual} onChange={(e) => setFb({ ...fb, residual: e.target.value })} placeholder="0,00" />
            </label>
            <label className={rotulo}>
              Vida útil (meses)
              <input className={campo} inputMode="numeric" value={fb.vida} onChange={(e) => setFb({ ...fb, vida: e.target.value.replace(/\D/g, "") })} required />
            </label>
            <label className={rotulo}>
              Vendido/descartado em
              <input type="date" className={campo} value={fb.baixa} onChange={(e) => setFb({ ...fb, baixa: e.target.value })} />
            </label>
            <div className="flex items-end gap-2 sm:col-span-3">
              <button type="submit" className={botao} disabled={pending || !fb.descricao.trim()}>
                Salvar
              </button>
              <button type="button" className={secundario} onClick={() => setFb(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
        {dados.bens.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nenhum bem cadastrado. Comece pelos equipamentos de maior valor.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500 dark:border-slate-800">
                  <th scope="col" className="py-2 font-medium">Bem</th>
                  <th scope="col" className="py-2 pl-3 font-medium">Compra</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Valor</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Por mês</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Depreciado</th>
                  <th scope="col" className="py-2 pl-3 text-right font-medium">Valor contábil</th>
                  <th scope="col" className="py-2 pl-3"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dados.bens.map((x) => (
                  <tr key={x.id}>
                    <td className="py-2">
                      {x.descricao}
                      <span className="block text-xs text-slate-500">
                        {CATEGORIAS_BEM[x.categoria as CategoriaBem]?.rotulo ?? x.categoria} · {x.vidaUtilMeses} meses{x.baixa ? ` · baixado em ${brDate(x.baixa)}` : ""}
                      </span>
                    </td>
                    <td className="py-2 pl-3 tabular-nums">{brDate(x.aquisicao)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{formatBRL(x.valorCentavos)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{formatBRL(x.mensalCentavos)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{formatBRL(x.acumuladaCentavos)}</td>
                    <td className="py-2 pl-3 text-right font-semibold tabular-nums">{formatBRL(x.liquidoCentavos)}</td>
                    <td className="py-2 pl-3 text-right whitespace-nowrap">
                      {dados.podeEditar && (
                        <span className="inline-flex gap-3">
                          <button type="button" className={link} disabled={pending} onClick={() => setFb({ id: x.id, descricao: x.descricao, categoria: x.categoria as CategoriaBem, aquisicao: x.aquisicao, valor: reais(x.valorCentavos), residual: x.residualCentavos ? reais(x.residualCentavos) : "", vida: String(x.vidaUtilMeses), baixa: x.baixa ?? "" })}>
                            Editar
                          </button>
                          <button type="button" className={link} disabled={pending} onClick={async () => (await confirmar({ titulo: `Apagar "${x.descricao}"?`, texto: "Venda ou descarte se registra em Editar › Vendido/descartado.", acao: "Apagar", perigo: true })) && rodar(() => removerBem(x.id, entidadeId), "Bem apagado.")}>
                            Apagar
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="manuais-titulo">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="manuais-titulo" className="font-semibold">
              Linhas informadas
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">O que o sistema não sabe: empréstimos, financiamentos, impostos parcelados, estoque, capital social. Atualize o saldo no fechamento.</p>
          </div>
          {dados.podeEditar && !fi && (
            <button type="button" className={botao} onClick={() => setFi({ grupo: "PNC", descricao: "", valor: "" })}>
              Nova linha
            </button>
          )}
        </div>
        {fi && (
          <form
            className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-[12rem_1fr_10rem_auto] dark:bg-white/5"
            onSubmit={(e) => {
              e.preventDefault();
              salvarI();
            }}
          >
            <label className={rotulo}>
              Grupo
              <select className={campo} value={fi.grupo} onChange={(e) => setFi({ ...fi, grupo: e.target.value as Grupo })}>
                {(Object.keys(GRUPOS) as Grupo[]).map((g) => (
                  <option key={g} value={g}>
                    {GRUPOS[g]}
                  </option>
                ))}
              </select>
            </label>
            <label className={rotulo}>
              Descrição
              <input className={campo} value={fi.descricao} onChange={(e) => setFi({ ...fi, descricao: e.target.value })} placeholder="Empréstimo Banco do Brasil (saldo devedor)" required maxLength={150} />
            </label>
            <label className={rotulo}>
              Saldo (R$)
              <input className={campo} inputMode="decimal" value={fi.valor} onChange={(e) => setFi({ ...fi, valor: e.target.value })} placeholder="0,00" required />
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className={botao} disabled={pending || !fi.descricao.trim()}>
                Salvar
              </button>
              <button type="button" className={secundario} onClick={() => setFi(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
        {dados.manuais.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nenhuma linha informada.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {dados.manuais.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {m.descricao} <span className="text-xs text-slate-500">· {GRUPOS[m.grupo as Grupo] ?? m.grupo}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className={`tabular-nums ${tom(m.valorCentavos)}`}>{formatBRL(m.valorCentavos)}</span>
                  {dados.podeEditar && (
                    <>
                      <button type="button" className={link} disabled={pending} onClick={() => setFi({ id: m.id, grupo: m.grupo as Grupo, descricao: m.descricao, valor: (m.valorCentavos < 0 ? "-" : "") + reais(Math.abs(m.valorCentavos)) })}>
                        Editar
                      </button>
                      <button type="button" className={link} disabled={pending} onClick={async () => (await confirmar({ titulo: `Apagar "${m.descricao}"?`, acao: "Apagar", perigo: true })) && rodar(() => removerItemBalanco(m.id, entidadeId), "Linha apagada.")}>
                        Apagar
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
