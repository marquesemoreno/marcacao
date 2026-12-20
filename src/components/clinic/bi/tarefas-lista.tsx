"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { concluirTarefa, gerarRoteiroFechamento, removerTarefa, salvarTarefa, type TarefaItem } from "@/actions/fin-tarefas";
import type { SituacaoTarefa } from "@/lib/fin/tarefas";
import { confirmar } from "@/lib/perguntar";
import { biCard as card, brDate, monthLabel } from "./shared";

type Dados = { itens: TarefaItem[]; responsaveis: { id: string; nome: string }[]; hoje: string; mesFechamento: string; podeEditar: boolean; meuId: string };
type Form = { id?: string; titulo: string; descricao: string; responsavelId: string; prazo: string };

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const secundario = "inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";

const SELO: Record<SituacaoTarefa, { texto: string; cls: string } | null> = {
  ATRASADA: { texto: "atrasada", cls: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" },
  HOJE: { texto: "vence hoje", cls: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" },
  SEMANA: { texto: "esta semana", cls: "bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200" },
  DEPOIS: null,
  FEITA: null,
};
type Filtro = "minhas" | "abertas" | "feitas";

/** Lista de tarefas do cliente: nova tarefa, roteiro do fechamento, concluir e reabrir. */
export function TarefasLista({ dados, entidadeId, basePath }: { dados: Dados; entidadeId: string; basePath: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("abertas");
  const [mesRoteiro, setMesRoteiro] = useState(dados.mesFechamento);
  const [respRoteiro, setRespRoteiro] = useState(dados.responsaveis.some((p) => p.id === dados.meuId) ? dados.meuId : "");

  const abertas = dados.itens.filter((t) => !t.concluidaEm);
  const lista = filtro === "feitas" ? dados.itens.filter((t) => t.concluidaEm) : filtro === "minhas" ? abertas.filter((t) => t.responsavelId === dados.meuId) : abertas;
  const atrasadas = abertas.filter((t) => t.situacao === "ATRASADA").length;

  const salvar = () =>
    start(async () => {
      if (!f) return;
      const r = await salvarTarefa({ id: f.id, titulo: f.titulo, descricao: f.descricao, responsavelId: f.responsavelId || null, prazo: f.prazo || null }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(f.id ? "Tarefa atualizada." : "Tarefa criada.");
      setF(null);
      router.refresh();
    });
  const marcar = (t: TarefaItem) =>
    start(async () => {
      const r = await concluirTarefa(t.id, !t.concluidaEm, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  const remover = (t: TarefaItem) =>
    start(async () => {
      if (!(await confirmar({ titulo: `Apagar a tarefa "${t.titulo}"?`, acao: "Apagar", perigo: true }))) return;
      const r = await removerTarefa(t.id, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  const gerar = () =>
    start(async () => {
      const r = await gerarRoteiroFechamento(mesRoteiro, respRoteiro || null, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast[r.criadas ? "success" : "info"](r.criadas ? `${r.criadas} passo(s) do fechamento de ${monthLabel(mesRoteiro)} criados.` : `O roteiro de ${monthLabel(mesRoteiro)} já existe.`);
      router.refresh();
    });

  const meses = Array.from({ length: 4 }, (_, i) => {
    const [y, m] = dados.mesFechamento.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 - i + 1, 1)).toISOString().slice(0, 7);
  });

  return (
    <div className="space-y-4">
      <section className={card} aria-labelledby="tarefas-titulo">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="tarefas-titulo" className="text-base font-semibold">
              Tarefas
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              O que a equipe tem de fazer neste cliente, com responsável e prazo. {abertas.length} aberta(s)
              {atrasadas > 0 && <span className="font-semibold text-rose-700 dark:text-rose-400">, {atrasadas} atrasada(s)</span>}.
            </p>
          </div>
          {dados.podeEditar && !f && (
            <button type="button" className={botao} onClick={() => setF({ titulo: "", descricao: "", responsavelId: respRoteiro, prazo: "" })}>
              Nova tarefa
            </button>
          )}
        </div>

        {f && (
          <form
            className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-[2fr_1fr_1fr] dark:bg-white/5"
            onSubmit={(e) => {
              e.preventDefault();
              salvar();
            }}
          >
            <label className="text-xs text-slate-600 dark:text-slate-400 sm:col-span-3">
              O que fazer
              <input className={`${campo} mt-1 w-full`} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Cobrar o extrato de novembro do Itaú" required maxLength={200} />
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Detalhes (opcional)
              <input className={`${campo} mt-1 w-full`} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} maxLength={2000} />
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Responsável
              <select className={`${campo} mt-1 w-full`} value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })}>
                <option value="">Ninguém ainda</option>
                {dados.responsaveis.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Prazo
              <input type="date" className={`${campo} mt-1 w-full`} value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} />
            </label>
            <div className="flex gap-2 sm:col-span-3">
              <button type="submit" className={botao} disabled={pending || !f.titulo.trim()}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Salvar
              </button>
              <button type="button" className={secundario} onClick={() => setF(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}

        <div className="mt-4 flex flex-wrap gap-1" role="group" aria-label="Filtrar tarefas">
          {(
            [
              ["abertas", "Abertas"],
              ["minhas", "Minhas"],
              ["feitas", "Feitas"],
            ] as const
          ).map(([k, r]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filtro === k}
              onClick={() => setFiltro(k)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${filtro === k ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
            >
              {r}
            </button>
          ))}
        </div>

        {lista.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{filtro === "feitas" ? "Nenhuma tarefa feita ainda." : "Nada em aberto aqui."}</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {lista.map((t) => {
              const selo = SELO[t.situacao];
              return (
                <li key={t.id} className="flex items-start gap-3 py-2.5">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={!!t.concluidaEm}
                    disabled={!dados.podeEditar || pending}
                    onChange={() => marcar(t)}
                    aria-label={t.concluidaEm ? `Reabrir: ${t.titulo}` : `Marcar como feita: ${t.titulo}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${t.concluidaEm ? "text-slate-400 line-through" : "font-medium"}`}>{t.titulo}</p>
                    {t.descricao && <p className="text-xs text-slate-500">{t.descricao}</p>}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{t.responsavel ?? "sem responsável"}</span>
                      <span>· {t.prazo ? `prazo ${brDate(t.prazo)}` : "sem prazo"}</span>
                      {t.concluidaEm && <span>· feita em {brDate(t.concluidaEm)}</span>}
                      {selo && <span className={`rounded-full px-2 py-0.5 text-[11px] ${selo.cls}`}>{selo.texto}</span>}
                      {t.aba && !t.concluidaEm && (
                        <Link href={`${basePath}?aba=${t.aba}${t.mesRef && (t.aba === "dre" || t.aba === "cruzamento") ? `&mes=${t.mesRef}` : ""}`} className="font-medium underline">
                          Abrir
                        </Link>
                      )}
                    </p>
                  </div>
                  {dados.podeEditar && (
                    <div className="flex shrink-0 gap-3">
                      {!t.concluidaEm && (
                        <button type="button" className={link} disabled={pending} onClick={() => setF({ id: t.id, titulo: t.titulo, descricao: t.descricao ?? "", responsavelId: t.responsavelId ?? "", prazo: t.prazo ?? "" })}>
                          Editar
                        </button>
                      )}
                      <button type="button" className={link} disabled={pending} onClick={() => remover(t)}>
                        Apagar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {dados.podeEditar && (
        <section className={card} aria-labelledby="roteiro-titulo">
          <h3 id="roteiro-titulo" className="text-base font-semibold">
            Roteiro do fechamento
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cria de uma vez os passos do fechamento do mês (conciliar, banco a identificar, classificar, obrigatórias, auditoria, cruzamento, DRE), com prazo
            entre os dias 5 e 10 do mês seguinte. Passo que já existe não é criado de novo.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Mês fechado
              <select className={`${campo} mt-1 block`} value={mesRoteiro} onChange={(e) => setMesRoteiro(e.target.value)}>
                {meses.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-400">
              Responsável
              <select className={`${campo} mt-1 block`} value={respRoteiro} onChange={(e) => setRespRoteiro(e.target.value)}>
                <option value="">Ninguém ainda</option>
                {dados.responsaveis.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={botao} disabled={pending} onClick={gerar}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Criar o roteiro
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
