"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { removerMemoria, salvarMemoria, type MemoriaView } from "@/actions/clinic-memoria";
import { ROTULO_TIPO, TIPOS_MEMORIA, type NotaMemoria, type TipoMemoria } from "@/lib/clinic-memoria";
import { confirmar } from "@/lib/perguntar";

type Form = { id?: string; tipo: TipoMemoria; titulo: string; conteudo: string };
const field =
  "mt-1 w-full rounded-2xl border border-slate-200 bg-white/80 p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-70 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100";
const botao = "inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-white dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const br = (ymd: string) => ymd.split("-").reverse().join("/");

/** IA › Base interna do Copiloto da Recepção: decisões, processos e contratos da clínica. */
export function MemoriaInterna({ dados }: { dados: MemoriaView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);

  const salvar = () =>
    start(async () => {
      if (!f) return;
      const r = await salvarMemoria(f);
      if (!r.ok) return void toast.error(r.error);
      toast.success(f.id ? "Nota atualizada." : "Nota criada.");
      setF(null);
      router.refresh();
    });
  const remover = (n: NotaMemoria) =>
    start(async () => {
      if (!(await confirmar({ titulo: `Tirar "${n.titulo}" da base interna?`, acao: "Tirar", perigo: true }))) return;
      const r = await removerMemoria(n.id);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });

  return (
    <section className="glass-surface p-5" aria-labelledby="memoria-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="memoria-titulo" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Base interna do Copiloto da Recepção
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Decisões, processos e contratos da clínica. A equipe pergunta ao Copiloto (&quot;retorno com 20 dias cobra?&quot;) e ele responde por aqui. Fica só
            com a equipe: nunca vai para a resposta ao paciente.
          </p>
        </div>
        {dados.disponivel && dados.podeEditar && !f && (
          <button type="button" className={botao} onClick={() => setF({ tipo: "DECISAO", titulo: "", conteudo: "" })}>
            Nova nota
          </button>
        )}
      </div>

      {!dados.disponivel ? (
        <p className="mt-3 text-sm text-slate-500">A base interna aparece depois que a atualização do banco for aplicada.</p>
      ) : (
        <>
          {f && (
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                salvar();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <label className="text-xs text-slate-600 dark:text-slate-400">
                  Tipo
                  <select className={field} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoMemoria })}>
                    {TIPOS_MEMORIA.map((t) => (
                      <option key={t} value={t}>
                        {ROTULO_TIPO[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-400">
                  Título
                  <input className={field} value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} placeholder="Retorno: até quantos dias não cobra" maxLength={150} required />
                </label>
              </div>
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Texto
                <textarea
                  className={`${field} min-h-28`}
                  value={f.conteudo}
                  onChange={(e) => setF({ ...f, conteudo: e.target.value })}
                  maxLength={4000}
                  required
                  placeholder="Retorno até 30 dias da consulta não cobra. Depois disso, é consulta nova. Decidido na reunião de 10/11."
                />
              </label>
              <p className="text-xs text-slate-500">Não coloque dados de paciente aqui.</p>
              <div className="flex gap-2">
                <button type="submit" className={botao} disabled={pending || !f.titulo.trim() || !f.conteudo.trim()}>
                  Salvar
                </button>
                <button type="button" className="h-9 rounded-full px-4 text-sm font-medium text-slate-700 hover:bg-white/70 dark:text-slate-200 dark:hover:bg-white/10" onClick={() => setF(null)}>
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {dados.notas.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              {dados.podeEditar ? "Nenhuma nota ainda. Comece pelas regras que a recepção mais pergunta." : "Nenhuma nota ainda. A gestão cadastra aqui."}
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-900/[0.05] dark:divide-white/[0.06]">
              {dados.notas.map((n) => (
                <li key={n.id} className="flex items-start gap-3 py-3">
                  <span className="mt-0.5 shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-200">{ROTULO_TIPO[n.tipo]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{n.titulo}</p>
                    <p className="whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{n.conteudo}</p>
                    <p className="mt-0.5 text-xs text-slate-500">atualizada em {br(n.atualizadoEm)}</p>
                  </div>
                  {dados.podeEditar && (
                    <div className="flex shrink-0 gap-3">
                      <button type="button" className={link} disabled={pending} onClick={() => setF({ id: n.id, tipo: n.tipo, titulo: n.titulo, conteudo: n.conteudo })}>
                        Editar
                      </button>
                      <button type="button" className={link} disabled={pending} onClick={() => remover(n)}>
                        Tirar
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
