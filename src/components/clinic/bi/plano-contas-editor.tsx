"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { criarConta, editarConta, type PlanoContasData } from "@/actions/fin-plano-contas";
import { TIPOS_FLUXO, ROTULO_FLUXO, fluxoPadrao, type DreGroup, type TipoFluxo } from "@/lib/fin/chart-of-accounts";
import { biCard as card } from "./shared";

type Conta = PlanoContasData["contas"][number];
type Form = { modo: "nova"; paiCodigo: string; grupoDre: string; nome: string; palavras: string; tipoFluxo: string } | { modo: "editar"; conta: Conta; nome: string; palavras: string; tipoFluxo: string };

const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const selo = "rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300";
const SEM_PERMISSAO = "O escritório do BPO cuida deste cadastro para a sua clínica.";

const raizDe = (codigo: string) => codigo.split(".")[0];
const nivel = (codigo: string) => codigo.split(".").length;

/** Cadastros › Plano de contas da empresa: criar dentro de um grupo, renomear, palavras-chave,
 * tipo de fluxo, desativar. Códigos não mudam (a classificação do ERP e os relatórios usam). */
export function PlanoContasEditor({ dados, entidadeId }: { dados: PlanoContasData; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<Form | null>(null);
  const raizes = dados.contas.filter((c) => nivel(c.codigo) === 1);
  const folhas = dados.contas.filter((c) => c.aceitaLancamento);

  const rodar = (acao: () => Promise<{ ok: boolean; error?: string }>, sucesso: string) =>
    start(async () => {
      const r = await acao();
      if (!r.ok) return void toast.error(r.error ?? "Não foi possível salvar.");
      toast.success(sucesso);
      setF(null);
      router.refresh();
    });

  const salvar = () => {
    if (!f) return;
    if (f.modo === "nova") return rodar(() => criarConta({ paiCodigo: f.paiCodigo, nome: f.nome, palavras: f.palavras, tipoFluxo: f.tipoFluxo || undefined }, entidadeId), "Conta criada.");
    const c = f.conta;
    const mudouFluxo = c.aceitaLancamento && f.tipoFluxo !== (c.tipoFluxo ?? "");
    rodar(() => editarConta(c.id, { nome: f.nome, palavras: f.palavras, ...(mudouFluxo && { tipoFluxo: f.tipoFluxo }) }, entidadeId), "Conta salva.");
  };

  const formulario = (f: Form) => {
    const grupo = (f.modo === "nova" ? f.grupoDre : f.conta.grupoDre) as DreGroup;
    const temFluxo = f.modo === "nova" || f.conta.aceitaLancamento;
    const fluxoTravado = f.modo === "editar" && (f.conta.temLancamento || !!f.conta.papelSistema);
    return (
      <tr>
        <td colSpan={4} className="py-2">
          <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
            <label className="grid gap-1 text-xs">
              Nome
              <input autoFocus value={f.nome} maxLength={120} onChange={(e) => setF({ ...f, nome: e.target.value })} className={`${campo} w-64`} />
            </label>
            <label className="grid gap-1 text-xs">
              Palavras-chave (separe por vírgula)
              <input value={f.palavras} onChange={(e) => setF({ ...f, palavras: e.target.value })} placeholder="ex.: aluguel, locação" className={`${campo} w-64`} />
            </label>
            {temFluxo && (
              <label className="grid gap-1 text-xs">
                Tipo de fluxo
                <select value={f.tipoFluxo} disabled={fluxoTravado} onChange={(e) => setF({ ...f, tipoFluxo: e.target.value })} className={campo}>
                  {f.modo === "nova" && <option value="">{fluxoPadrao(grupo) ? `Padrão do grupo (${ROTULO_FLUXO[fluxoPadrao(grupo)!]})` : "Escolha…"}</option>}
                  {TIPOS_FLUXO.map((t) => (
                    <option key={t} value={t}>
                      {ROTULO_FLUXO[t]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" onClick={salvar} disabled={pending || !f.nome.trim()} className={botao}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar
            </button>
            <button type="button" onClick={() => setF(null)} className={link}>
              Cancelar
            </button>
            {fluxoTravado && <p className="w-full text-xs text-slate-500">O tipo de fluxo não muda: {f.modo === "editar" && f.conta.papelSistema ? "a automação usa esta conta." : "a conta já tem lançamento. Crie outra conta se precisar."}</p>}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <section className={card} aria-labelledby="plano-titulo" id="plano-contas">
      <h3 id="plano-titulo" className="text-base font-semibold">
        Plano de contas
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {folhas.length} contas para lançar, em grupos que montam a DRE. Crie contas dentro dos grupos, ajuste nomes e palavras-chave, desative a que não usa (ela continua nos relatórios). Os
        códigos não mudam.
      </p>
      {!dados.proprio && dados.podeEditar && <p className="mt-1 text-xs text-slate-500">Esta empresa usa o modelo padrão de saúde. A primeira mudança cria a cópia dela; os lançamentos vão junto.</p>}
      {dados.daMatriz && <p className="mt-1 text-xs text-slate-500">Filial usa o plano da matriz: as mudanças são feitas pela matriz.</p>}
      {!dados.podeEditar && !dados.daMatriz && <p className="mt-1 text-xs text-slate-500">{SEM_PERMISSAO}</p>}

      <div className="mt-3 space-y-2">
        {raizes.map((raiz) => {
          const daRaiz = dados.contas.filter((c) => raizDe(c.codigo) === raiz.codigo);
          return (
            <details key={raiz.codigo} className="rounded-lg border border-slate-200 dark:border-slate-800">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                {raiz.codigo} {raiz.nome} <span className="font-normal text-slate-500">· {daRaiz.filter((c) => c.aceitaLancamento).length} conta(s)</span>
              </summary>
              <table className="w-full text-sm">
                <tbody>
                  {daRaiz.map((c) => (
                    <Fragment key={c.id}>
                      <tr className={`border-t border-slate-100 dark:border-slate-800 ${c.ativo ? "" : "text-slate-400"}`}>
                        <td className="py-1.5 pr-2 align-top tabular-nums" style={{ paddingLeft: `${0.75 + (nivel(c.codigo) - 1) * 1}rem` }}>
                          {c.codigo}
                        </td>
                        <td className="py-1.5 pr-2 align-top">
                          <span className={c.aceitaLancamento ? "" : "font-medium"}>{c.nome}</span>
                          <span className="ml-2 inline-flex flex-wrap gap-1">
                            {!c.ativo && <span className={selo}>desativada</span>}
                            {c.papelSistema && <span className={selo}>do sistema</span>}
                            {c.temLancamento && <span className={selo}>com lançamento</span>}
                          </span>
                          {c.palavrasChave.length > 0 && <span className="block text-xs text-slate-500">{c.palavrasChave.join(", ")}</span>}
                        </td>
                        <td className="py-1.5 pr-2 align-top text-xs text-slate-500">{c.tipoFluxo ? ROTULO_FLUXO[c.tipoFluxo as TipoFluxo] : ""}</td>
                        <td className="py-1.5 pr-3 text-right align-top whitespace-nowrap">
                          {dados.podeEditar && (
                            <span className="inline-flex gap-3">
                              {!c.aceitaLancamento && nivel(c.codigo) < 3 && (
                                <button type="button" className={link} onClick={() => setF({ modo: "nova", paiCodigo: c.codigo, grupoDre: c.grupoDre, nome: "", palavras: "", tipoFluxo: "" })}>
                                  + Conta
                                </button>
                              )}
                              <button type="button" className={link} onClick={() => setF({ modo: "editar", conta: c, nome: c.nome, palavras: c.palavrasChave.join(", "), tipoFluxo: c.tipoFluxo ?? "" })}>
                                Editar
                              </button>
                              {c.aceitaLancamento && !c.papelSistema && (
                                <button type="button" className={link} disabled={pending} onClick={() => rodar(() => editarConta(c.id, { ativo: !c.ativo }, entidadeId), c.ativo ? "Conta desativada." : "Conta reativada.")}>
                                  {c.ativo ? "Desativar" : "Reativar"}
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                      {f && ((f.modo === "editar" && f.conta.id === c.id) || (f.modo === "nova" && f.paiCodigo === c.codigo)) && formulario(f)}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </details>
          );
        })}
      </div>
    </section>
  );
}
