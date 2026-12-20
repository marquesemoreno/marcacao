"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { lancarFaltantes, removerObrigatoria, salvarObrigatoria, sugerirValorMedio } from "@/actions/fin-obrigatorias";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { confirmar } from "@/lib/perguntar";
import { biCard as card } from "./shared";

type Item = {
  id: string;
  nome: string;
  contaId: string;
  contraparteId: string | null;
  valorMedioCentavos: number;
  diaVencimento: number | null;
  conta: string;
  contraparte: string | null;
  falta: boolean;
  emAprovacao: boolean;
  atrasada: boolean;
};
type Dados = { mes: string; itens: Item[]; contas: { id: string; rotulo: string }[]; contrapartes: { id: string; nome: string }[] };
type Form = { id?: string; nome: string; contaId: string; contraparteId: string; valor: string; dia: string };

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const reais = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SUGESTOES = ["Aluguel", "Condomínio", "Energia", "Água", "Internet", "Telefone", "Contador", "Folha de pagamento", "Pró-labore", "Simples Nacional", "Sistema"];

/** Cadastros › Contas obrigatórias: o que todo mês tem de aparecer, com o valor médio. */
export function ContasObrigatorias({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);
  const faltam = dados.itens.filter((i) => i.falta);

  const salvar = () =>
    start(async () => {
      if (!f) return;
      let centavos: number;
      try {
        centavos = toCentavos(f.valor || "0");
      } catch {
        return void toast.error("Valor médio no formato 1.234,56.");
      }
      const r = await salvarObrigatoria({ id: f.id, nome: f.nome, contaId: f.contaId, contraparteId: f.contraparteId || null, valorMedioCentavos: centavos, diaVencimento: f.dia ? Number(f.dia) : null }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(f.id ? "Conta obrigatória atualizada." : "Conta obrigatória criada.");
      setF(null);
      router.refresh();
    });
  const sugerir = () =>
    start(async () => {
      if (!f?.contaId) return void toast.error("Escolha a conta do plano primeiro.");
      const r = await sugerirValorMedio({ nome: f.nome, contaId: f.contaId, contraparteId: f.contraparteId || null }, entidadeId);
      if (r.centavos == null) return void toast.info("Sem lançamentos desta conta nos últimos meses.");
      setF({ ...f, valor: reais(r.centavos) });
      toast.success("Média dos últimos 3 meses com valor.");
    });
  const remover = (i: Item) =>
    start(async () => {
      if (!(await confirmar({ titulo: `Tirar "${i.nome}" das contas obrigatórias?`, acao: "Tirar", perigo: true }))) return;
      const r = await removerObrigatoria(i.id, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  const lancar = () =>
    start(async () => {
      if (!(await confirmar({ titulo: `Lançar ${faltam.length} conta(s) em rascunho?`, texto: "Entram com o valor médio. Confira o valor real antes de enviar.", acao: "Lançar" }))) return;
      const r = await lancarFaltantes(dados.mes, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      if (r.erros.length) toast.error(r.erros.join(" · "));
      if (r.criadas) toast.success(`${r.criadas} conta(s) em rascunho em Contas a pagar.`);
      router.refresh();
    });

  return (
    <section className={card} id="obrigatorias" aria-labelledby="obrigatorias-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="obrigatorias-titulo" className="text-base font-semibold">
            Contas obrigatórias
          </h3>
          <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            O que todo mês tem de aparecer, com o valor médio. Se uma não for lançada, o Início avisa e a DRE do mês pode ser vista &quot;arbitrada&quot;, com a média no lugar. Com fornecedor, é ele que identifica a conta; sem, o nome tem de estar na descrição.
          </p>
        </div>
        <button type="button" className={botao} onClick={() => setF({ nome: "", contaId: "", contraparteId: "", valor: "", dia: "" })}>
          Nova conta obrigatória
        </button>
      </div>

      {f && (
        <form
          className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            salvar();
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Nome
            <input list="obrigatorias-sugestoes" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Aluguel" className={campo} required />
            <datalist id="obrigatorias-sugestoes">
              {SUGESTOES.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Conta do plano
            <select value={f.contaId} onChange={(e) => setF({ ...f, contaId: e.target.value })} className={campo} required>
              <option value="">Escolha…</option>
              {dados.contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Fornecedor (opcional)
            <select value={f.contraparteId} onChange={(e) => setF({ ...f, contraparteId: e.target.value })} className={campo}>
              <option value="">— achar pelo nome na descrição</option>
              {dados.contrapartes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Valor médio (R$)
            <span className="flex items-center gap-2">
              <input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder="1.500,00" inputMode="decimal" className={`${campo} w-full`} required />
              <button type="button" className={link} onClick={sugerir} disabled={pending}>
                Pela média
              </button>
            </span>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Dia de vencimento (opcional)
            <input value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value.replace(/\D/g, "").slice(0, 2) })} placeholder="10" inputMode="numeric" className={campo} />
          </label>
          <div className="flex items-end gap-2">
            <button type="submit" className={botao} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Salvar
            </button>
            <button type="button" className={link} onClick={() => setF(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {dados.itens.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nenhuma ainda. Comece por aluguel, energia, contador e folha.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                <th className="py-2 pr-3 font-medium">Conta</th>
                <th className="py-2 pr-3 font-medium">Plano · fornecedor</th>
                <th className="py-2 pr-3 text-right font-medium">Valor médio</th>
                <th className="py-2 pr-3 font-medium">Vence</th>
                <th className="py-2 pr-3 font-medium">Este mês</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {dados.itens.map((i) => (
                <tr key={i.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-3 font-medium">{i.nome}</td>
                  <td className="py-2 pr-3 text-xs text-slate-600 dark:text-slate-400">
                    {i.conta}
                    {i.contraparte && ` · ${i.contraparte}`}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatBRL(i.valorMedioCentavos)}</td>
                  <td className="py-2 pr-3 tabular-nums">{i.diaVencimento ? `dia ${i.diaVencimento}` : "—"}</td>
                  <td className="py-2 pr-3">
                    {i.emAprovacao ? (
                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] text-sky-900 dark:bg-sky-950/40 dark:text-sky-200" title="Lançada em rascunho ou aguardando aprovação: ainda fora do resultado da DRE.">
                        em aprovação
                      </span>
                    ) : !i.falta ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">lançada</span>
                    ) : (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${i.atrasada ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"}`}>
                        {i.atrasada ? "faltou lançar" : "ainda não chegou"}
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      className={link}
                      onClick={() => setF({ id: i.id, nome: i.nome, contaId: i.contaId, contraparteId: i.contraparteId ?? "", valor: reais(i.valorMedioCentavos), dia: i.diaVencimento ? String(i.diaVencimento) : "" })}
                    >
                      Editar
                    </button>{" "}
                    <button type="button" className={link} onClick={() => remover(i)} disabled={pending}>
                      Tirar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {faltam.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-slate-600 dark:text-slate-300">
            {faltam.length} não lançada(s) este mês, {formatBRL(faltam.reduce((s, i) => s + i.valorMedioCentavos, 0))} pela média.
          </span>
          <BotaoLancar onClick={lancar} pending={pending} />
        </div>
      )}
    </section>
  );
}

function BotaoLancar({ onClick, pending }: { onClick: () => void; pending: boolean }) {
  return (
    <button type="button" className="text-sm font-semibold text-slate-900 underline disabled:opacity-40 dark:text-slate-100" onClick={onClick} disabled={pending}>
      Lançar os faltantes em rascunho
    </button>
  );
}

/** DRE: botão "Lançar os faltantes" do mês mostrado. */
export function LancarFaltantesDre({ mes, entidadeId }: { mes: string; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <BotaoLancar
      pending={pending}
      onClick={() =>
        start(async () => {
          if (!(await confirmar({ titulo: "Lançar as contas que faltam em rascunho?", texto: "São as contas obrigatórias do mês, com o valor médio. Confira o valor real antes de enviar.", acao: "Lançar" }))) return;
          const r = await lancarFaltantes(mes, entidadeId);
          if (!r.ok) return void toast.error(r.error);
          if (r.erros.length) toast.error(r.erros.join(" · "));
          if (r.criadas) toast.success(`${r.criadas} conta(s) em rascunho em Contas a pagar.`);
          router.refresh();
        })
      }
    />
  );
}
