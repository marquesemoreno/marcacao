"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Target } from "lucide-react";
import { salvarMeta, salvarMetaConta } from "@/actions/fin-metas";
import type { ProgressoConta } from "@/lib/fin/metas-contas";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import type { PontoEquilibrio, Situacao } from "@/lib/fin/metas";
import { biCard as card } from "./shared";

type Item = { real: number; meta: number; pctBp: number | null; projecaoCentavos: number | null; situacao: Situacao } | null;
export type MetasDados = {
  disponivel: boolean;
  propria: boolean;
  valores: { receitaCentavos: number | null; resultadoCentavos: number | null; gastoMaxCentavos: number | null };
  receita: Item;
  resultado: Item;
  gastos: Item;
  pontoEquilibrio: PontoEquilibrio | null;
  mesAberto: boolean;
  contas: ProgressoConta[] | null;
};
type ContaPlano = { codigo: string; nome: string };

const ROTULO: Record<Situacao, string> = {
  ATINGIDA: "meta atingida",
  ABAIXO: "abaixo da meta",
  NO_RITMO: "no ritmo de bater",
  FORA_DO_RITMO: "fora do ritmo",
  DENTRO: "dentro do teto",
  ESTOUROU: "passou do teto",
  VAI_ESTOURAR: "no ritmo de passar do teto",
  EM_ANDAMENTO: "cedo para projetar",
};
const BOA = new Set<Situacao>(["ATINGIDA", "NO_RITMO", "DENTRO"]);
const pct = (bp: number) => `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const reais = (c: number | null) => (c == null ? "" : (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const campo = "h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

/** DRE › Metas e ponto de equilíbrio. */
export function MetasDre({ dados, mes, entidadeId, plano }: { dados: MetasDados; mes: string; entidadeId?: string; plano: ContaPlano[] }) {
  const [editar, setEditar] = useState(false);
  const pe = dados.pontoEquilibrio;
  const semMeta = !dados.receita && !dados.resultado && !dados.gastos;
  return (
    <section className={card} aria-labelledby="metas-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 id="metas-titulo" className="flex items-center gap-2 text-base font-semibold">
          <Target className="h-4 w-4 text-slate-500" aria-hidden /> Metas e ponto de equilíbrio
        </h3>
        {dados.disponivel && (
          <button type="button" className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={() => setEditar((v) => !v)}>
            {editar ? "Fechar" : semMeta ? "Definir metas" : "Mudar metas"}
          </button>
        )}
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-4">
        <Barra titulo="Faturamento" item={dados.receita} mesAberto={dados.mesAberto} />
        <Barra titulo="Resultado" item={dados.resultado} mesAberto={dados.mesAberto} />
        <Barra titulo="Gastos (teto)" item={dados.gastos} mesAberto={dados.mesAberto} />
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Ponto de equilíbrio</p>
          {pe ? (
            <>
              <p className="mt-1 text-lg font-semibold tabular-nums">{formatBRL(pe.faturamentoCentavos)}</p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Fixos de <span className="tabular-nums">{formatBRL(pe.fixosCentavos)}</span> ÷ margem de {pct(pe.margemBp)}.{" "}
                <span className={pe.folgaCentavos >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}>
                  {pe.folgaCentavos >= 0 ? "Folga de " : "Faltam "}
                  <span className="tabular-nums">{formatBRL(Math.abs(pe.folgaCentavos))}</span>
                  {pe.folgaCentavos >= 0 ? "." : " para empatar."}
                </span>
              </p>
            </>
          ) : (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Sem receita ou com margem de contribuição negativa no mês: não há ponto de equilíbrio.</p>
          )}
        </div>
      </div>
      {!dados.disponivel && <p className="mt-3 text-xs text-slate-500">As metas aparecem depois que a atualização do banco (metas) for aplicada.</p>}
      {dados.disponivel && semMeta && !editar && <p className="mt-3 text-xs text-slate-500">Sem metas ainda. Defina uma padrão (vale todo mês) ou só para este mês.</p>}
      {editar && <FormMetas dados={dados} mes={mes} entidadeId={entidadeId} fechar={() => setEditar(false)} />}
      {dados.contas && <MetasContas contas={dados.contas} mes={mes} entidadeId={entidadeId} plano={plano} mesAberto={dados.mesAberto} />}
    </section>
  );
}

function Barra({ titulo, item, mesAberto }: { titulo: string; item: Item; mesAberto: boolean }) {
  if (!item)
    return (
      <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
        <p className="text-xs text-slate-500 dark:text-slate-400">{titulo}</p>
        <p className="mt-1 text-sm text-slate-400">sem meta</p>
      </div>
    );
  const largura = Math.max(0, Math.min(100, (item.pctBp ?? 0) / 100));
  const boa = BOA.has(item.situacao);
  const neutra = item.situacao === "EM_ANDAMENTO";
  return (
    <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
      <p className="text-xs text-slate-500 dark:text-slate-400">{titulo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{formatBRL(item.real)}</p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden>
        <div className={`h-full ${neutra ? "bg-slate-400" : boa ? "bg-emerald-500" : "bg-rose-500"}`} style={{ width: `${largura}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
        meta <span className="tabular-nums">{formatBRL(item.meta)}</span>
        {item.pctBp != null && ` · ${pct(item.pctBp)}`} · <span className={neutra ? "text-slate-500" : boa ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}>{ROTULO[item.situacao]}</span>
      </p>
      {mesAberto && item.projecaoCentavos != null && (
        <p className="text-xs text-slate-500">
          no ritmo atual: <span className="tabular-nums">{formatBRL(item.projecaoCentavos)}</span>
        </p>
      )}
    </div>
  );
}

function FormMetas({ dados, mes, entidadeId, fechar }: { dados: MetasDados; mes: string; entidadeId?: string; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [alvo, setAlvo] = useState<"MES" | "PADRAO">(dados.propria ? "MES" : "PADRAO");
  const [f, setF] = useState({ receita: reais(dados.valores.receitaCentavos), resultado: reais(dados.valores.resultadoCentavos), gasto: reais(dados.valores.gastoMaxCentavos) });
  const ler = (s: string) => {
    if (!s.trim()) return null;
    const neg = s.trim().startsWith("-");
    const c = toCentavos(s.replace("-", ""));
    return neg ? -c : c;
  };
  const salvar = () =>
    start(async () => {
      let v;
      try {
        v = { receitaCentavos: ler(f.receita), resultadoCentavos: ler(f.resultado), gastoMaxCentavos: ler(f.gasto) };
      } catch {
        return void toast.error("Valores no formato 1.234,56.");
      }
      const r = await salvarMeta({ mes: alvo === "MES" ? mes : "PADRAO", ...v }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Metas salvas.");
      fechar();
      router.refresh();
    });
  return (
    <form
      className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5"
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <fieldset className="flex flex-col gap-1 text-xs text-slate-600 sm:col-span-4 dark:text-slate-400">
        <legend className="mb-1">Vale para</legend>
        <span className="flex gap-4">
          <label className="flex items-center gap-1.5">
            <input type="radio" name="alvo" checked={alvo === "PADRAO"} onChange={() => setAlvo("PADRAO")} /> todo mês (padrão)
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="alvo" checked={alvo === "MES"} onChange={() => setAlvo("MES")} /> só este mês
          </label>
        </span>
      </fieldset>
      <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
        Faturamento (R$)
        <input value={f.receita} onChange={(e) => setF({ ...f, receita: e.target.value })} inputMode="decimal" placeholder="120.000,00" className={campo} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
        Resultado (R$)
        <input value={f.resultado} onChange={(e) => setF({ ...f, resultado: e.target.value })} inputMode="decimal" placeholder="20.000,00" className={campo} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
        Teto de gastos (R$)
        <input value={f.gasto} onChange={(e) => setF({ ...f, gasto: e.target.value })} inputMode="decimal" placeholder="100.000,00" className={campo} />
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" disabled={pending} className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Salvar
        </button>
      </div>
      <p className="text-xs text-slate-500 sm:col-span-4">Campo vazio = sem meta daquele número. Apagar todos tira a meta.</p>
    </form>
  );
}

/** Fatia 4f: meta por conta do plano, em R$. Receita (1.x) = alcançar; o resto = teto. */
function MetasContas({ contas, mes, entidadeId, plano, mesAberto }: { contas: ProgressoConta[]; mes: string; entidadeId?: string; plano: ContaPlano[]; mesAberto: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState({ conta: "", valor: "", alvo: "PADRAO" as "PADRAO" | "MES" });
  const opcoes = plano.filter((c) => /^[1-6](\.|$)/.test(c.codigo));
  const salvar = (contaCodigo: string, valorTexto: string, alvo: string, ok: string) =>
    start(async () => {
      let v: number | null;
      try {
        v = valorTexto.trim() ? toCentavos(valorTexto) : null;
      } catch {
        return void toast.error("Valor no formato 1.234,56.");
      }
      const r = await salvarMetaConta({ mes: alvo === "MES" ? mes : "PADRAO", contaCodigo, valorCentavos: v }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(ok);
      setAberto(false);
      setF({ conta: "", valor: "", alvo: "PADRAO" });
      router.refresh();
    });
  return (
    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Metas por conta</h4>
        <button type="button" className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300" onClick={() => setAberto((v) => !v)}>
          {aberto ? "Fechar" : "Pôr meta numa conta"}
        </button>
      </div>
      {contas.length === 0 && !aberto && <p className="mt-1 text-xs text-slate-500">Nenhuma ainda. Ex.: teto de R$ 3.000 em material, ou alvo de receita em consultas.</p>}
      {contas.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th scope="col" className="py-1 text-left font-normal">Conta</th>
                <th scope="col" className="py-1 text-right font-normal">Realizado</th>
                <th scope="col" className="py-1 text-right font-normal">Meta</th>
                <th scope="col" className="py-1 pl-3 text-left font-normal">Situação</th>
                <th scope="col" className="py-1"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {contas.map((c) => {
                const neutra = c.situacao === "EM_ANDAMENTO";
                const boa = BOA.has(c.situacao);
                return (
                  <tr key={c.contaCodigo} className="border-t border-slate-100 dark:border-slate-800">
                    <th scope="row" className="py-1 text-left font-normal">
                      {c.nome}
                      <span className="block text-xs text-slate-400">{c.sentido === "ALCANCAR" ? "alcançar" : "não passar"} · {c.propria ? "só este mês" : "todo mês"}</span>
                    </th>
                    <td className="py-1 text-right tabular-nums">{formatBRL(c.real)}</td>
                    <td className="py-1 text-right tabular-nums">{formatBRL(c.meta)}</td>
                    <td className="py-1 pl-3">
                      <span className={neutra ? "text-slate-500" : boa ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}>{ROTULO[c.situacao]}</span>
                      {mesAberto && c.projecaoCentavos != null && <span className="block text-xs text-slate-500 tabular-nums">no ritmo: {formatBRL(c.projecaoCentavos)}</span>}
                    </td>
                    <td className="py-1 text-right">
                      <button
                        type="button"
                        disabled={pending}
                        className="text-xs text-slate-500 hover:underline disabled:opacity-40"
                        onClick={() => salvar(c.contaCodigo, "", c.propria ? "MES" : "PADRAO", "Meta tirada.")}
                      >
                        Tirar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {aberto && (
        <form
          className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!f.conta) return void toast.error("Escolha a conta.");
            if (!f.valor.trim()) return void toast.error("Informe o valor da meta.");
            salvar(f.conta, f.valor, f.alvo, "Meta salva.");
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-600 sm:col-span-2 dark:text-slate-400">
            Conta
            <select value={f.conta} onChange={(e) => setF({ ...f, conta: e.target.value })} className={campo}>
              <option value="">Escolha…</option>
              {opcoes.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.codigo} {c.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Valor (R$)
            <input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} inputMode="decimal" placeholder="3.000,00" className={campo} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
            Vale para
            <select value={f.alvo} onChange={(e) => setF({ ...f, alvo: e.target.value as "PADRAO" | "MES" })} className={campo}>
              <option value="PADRAO">todo mês</option>
              <option value="MES">só este mês</option>
            </select>
          </label>
          <div className="flex items-end gap-2 sm:col-span-4">
            <button type="submit" disabled={pending} className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Salvar
            </button>
            <p className="text-xs text-slate-500">Conta de receita: meta para alcançar. As outras: teto para não passar. A conta soma as de baixo dela.</p>
          </div>
        </form>
      )}
    </div>
  );
}
