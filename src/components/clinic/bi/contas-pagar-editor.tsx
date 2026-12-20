"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { acaoTitulo, lancarJaPago, salvarAlcada, salvarTitulo, type ContasPagarData, type TituloInput } from "@/actions/fin-titulos";
import { previaRateio, mesMais, dividir, lerPct, pctTxt, rateioPadraoQuebrado } from "@/lib/fin/rateio";
import { ROTULO_ETAPA, ROTULO_EVENTO, type EtapaPagar, type EventoPagar } from "@/lib/fin/workflow";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { biCard as card, brDate, monthLabel } from "./shared";
import { CaixaEntrada, type Caixa, type DocCaixa } from "./caixa-entrada";
import { PagarLote } from "./pagar-lote";
import { ComprovanteBaixa } from "./comprovante-baixa";
import { estornarBaixa } from "@/actions/fin-conciliacao";
import { cobrarPorEmail, registrarCobranca } from "@/actions/fin-cobranca";
import { Recorrentes } from "./recorrentes";
import { datasRecorrencia, type Serie } from "@/lib/fin/recorrencia";
import { suggestChartCode } from "@/lib/fin/account-suggest";
import { FORMAS_PAGAMENTO } from "@/lib/fin/cadastros";
import { agruparFaturas, vencimentoFatura } from "@/lib/fin/cartao";
import { confirmar, pedirCodigo2fa, pedirTexto } from "@/lib/perguntar";
import { ImportarContas } from "./importar-contas";

type Dados = Extract<ContasPagarData, { ok: true }>;
type Titulo = Dados["titulos"][number];

const campo =
  "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

const TOM: Record<EtapaPagar, string> = {
  RASCUNHO: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  AGUARDANDO_APROVACAO: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  REJEITADO: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  APROVADO: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  AGENDADO: "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
  PAGO: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  CONCILIADO: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  CANCELADO: "bg-slate-100 text-slate-400 line-through dark:bg-slate-800",
};
const FORMAS = Object.entries(FORMAS_PAGAMENTO);

function lerReais(s: string): number | null {
  try {
    const c = toCentavos(s || "");
    return c > 0 ? c : null;
  } catch {
    return null;
  }
}
const reaisTxt = (c: number) => formatBRL(c).replace(/^R\$\s?/, "");

/** `modo`: "caixa" mostra só a caixa de entrada (e o formulário ao lançar), "pagar" só as contas; "tudo" junta (carteira do BPO). */
export function ContasPagarEditor({
  dados,
  entidadeId,
  caixa,
  modo = "tudo",
  recorrentes = null,
}: {
  dados: Dados;
  entidadeId?: string;
  caixa?: Caixa | null;
  modo?: "tudo" | "caixa" | "pagar";
  recorrentes?: { series: Serie[]; podeParar: boolean } | null;
}) {
  const [form, setForm] = useState<Titulo | "novo" | { doc: DocCaixa } | null>(null);
  const [importando, setImportando] = useState(false);
  const [filtro, setFiltro] = useState<EtapaPagar | "" | "REEMBOLSO" | "COBRAR">("");
  const contagem = useMemo(() => {
    const c: Partial<Record<EtapaPagar, number>> = {};
    for (const t of dados.titulos) c[t.etapa] = (c[t.etapa] ?? 0) + 1;
    return c;
  }, [dados.titulos]);
  const reembolsos = dados.titulos.filter((t) => t.reembolsoContraparteId && t.etapa !== "CANCELADO");
  const receber = dados.natureza === "RECEBER";
  // Régua de cobrança: o passo de hoje de cada conta a receber em aberto.
  const cobrar = dados.titulos.filter((t) => t.cobranca?.devido);
  const lista = filtro === "REEMBOLSO" ? reembolsos : filtro === "COBRAR" ? cobrar : dados.titulos.filter((t) => (filtro ? t.etapa === filtro : t.etapa !== "CANCELADO"));
  // Pagar em lote (B4): marca as contas aprovadas e paga de uma vez.
  const [sel, setSel] = useState<Set<string>>(new Set());
  const alternar = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pagaveis = lista.filter((t) => t.podePagar);
  const selecionados = dados.titulos.filter((t) => sel.has(t.id) && t.podePagar && t.parcelaId);
  const colunaPagar = dados.pagamentoDisponivel && dados.titulos.some((t) => t.podePagar);
  // Faturas do cartão (2d): pagar a fatura abre o lote com as contas aprovadas e a conta que paga.
  const faturas = agruparFaturas(dados.titulos);
  const [contaLote, setContaLote] = useState<string | undefined>();

  return (
    <div className="space-y-5">
      {caixa && modo !== "pagar" && (
        <CaixaEntrada
          caixa={caixa}
          entidadeId={entidadeId}
          podeLancar={dados.podeLancar}
          lancar={(doc) => {
            setForm({ doc });
            setTimeout(() => document.getElementById("form-conta")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          }}
        />
      )}
      {modo === "caixa" && form && (
        <section className={card}>
          <TituloForm
            key={form === "novo" ? "novo" : "doc" in form ? `doc-${form.doc.id}` : form.id}
            dados={dados}
            entidadeId={entidadeId}
            inicial={null}
            documento={form !== "novo" && "doc" in form ? form.doc : null}
            fechar={() => setForm(null)}
          />
        </section>
      )}
      {modo !== "caixa" && (
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-semibold">{receber ? "Contas a receber" : "Contas a pagar"}</h3>
            <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">
              Cada conta tem rateio por percentual ou valor (os centavos fecham sempre) e pode ter a competência dividida em meses — o IPTU anual entra 1/12
              por mês na DRE, pago à vista ou não.{" "}
              {receber
                ? "Aqui entra só a receita que o sistema da clínica não traz (aluguel de sala, venda, repasse): a conta nasce a receber, sem aprovação."
                : dados.semEscritorio
                  ? "A gestão lança e já aprova."
                  : "O escritório lança; a gestão aprova."}
            </p>
          </div>
          {dados.podeLancar && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setImportando(true)} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold dark:border-slate-700">
                Importar planilha
              </button>
              <button type="button" className={botao} onClick={() => setForm("novo")}>
                <Plus className="h-4 w-4" aria-hidden /> {receber ? "Nova conta a receber" : "Nova conta a pagar"}
              </button>
            </div>
          )}
        </div>
        {importando && <ImportarContas natureza={receber ? "RECEBER" : "PAGAR"} entidadeId={entidadeId} fechar={() => setImportando(false)} />}
        {form && (
          <TituloForm
            key={form === "novo" ? "novo" : "doc" in form ? `doc-${form.doc.id}` : form.id}
            dados={dados}
            entidadeId={entidadeId}
            inicial={form === "novo" || "doc" in form ? null : form}
            documento={form !== "novo" && "doc" in form ? form.doc : null}
            fechar={() => setForm(null)}
          />
        )}
        {selecionados.length > 0 && (
          <PagarLote
            receber={receber}
            key={contaLote ?? ""}
            contaInicial={contaLote}
            itens={selecionados.map((t) => ({ id: t.id, parcelaId: t.parcelaId!, descricao: t.descricao, contraparte: t.contraparte, faltaCentavos: t.faltaCentavos }))}
            contas={dados.contasBancarias}
            entidadeId={entidadeId}
            fechar={() => {
              setSel(new Set());
              setContaLote(undefined);
            }}
            tirar={alternar}
          />
        )}
        {faturas.length > 0 && (
          <div className="mt-4 space-y-1.5">
            <h4 className="text-sm font-semibold">Faturas do cartão</h4>
            {faturas.map((f) => {
              const c = dados.cartoes.find((x) => x.id === f.cartaoId);
              const pagaveis = f.itens.filter((t) => t.podePagar && t.parcelaId);
              return (
                <div key={`${f.cartaoId}|${f.vencimento}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                  <span className="font-medium">{c?.apelido ?? "Cartão"}</span>
                  <span className="tabular-nums">vence {brDate(f.vencimento)}</span>
                  <span className="text-slate-500">{f.itens.length === 1 ? "1 conta" : `${f.itens.length} contas`}</span>
                  <span className="font-medium tabular-nums">{formatBRL(f.totalCentavos)}</span>
                  {f.aguardando > 0 && <span className="text-xs text-amber-700 dark:text-amber-400">{f.aguardando} aguardando aprovação</span>}
                  {dados.pagamentoDisponivel && pagaveis.length > 0 && (
                    <button
                      type="button"
                      className="ml-auto rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-white dark:border-slate-700 dark:hover:bg-slate-900"
                      onClick={() => {
                        setContaLote(c?.contaPagamentoId ?? undefined);
                        setSel(new Set(pagaveis.map((t) => t.id)));
                      }}
                    >
                      Pagar fatura
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por etapa">
          <Chip ativo={filtro === ""} onClick={() => setFiltro("")}>
            Todas (sem canceladas)
          </Chip>
          {(Object.keys(ROTULO_ETAPA) as EtapaPagar[])
            .filter((e) => contagem[e])
            .map((e) => (
              <Chip key={e} ativo={filtro === e} onClick={() => setFiltro(e)}>
                {rotuloEtapa(e, receber)} ({contagem[e]})
              </Chip>
            ))}
          {reembolsos.length > 0 && (
            <Chip ativo={filtro === "REEMBOLSO"} onClick={() => setFiltro("REEMBOLSO")}>
              Reembolsos ({reembolsos.length})
            </Chip>
          )}
          {cobrar.length > 0 && (
            <Chip ativo={filtro === "COBRAR"} onClick={() => setFiltro("COBRAR")}>
              Cobrar hoje ({cobrar.length})
            </Chip>
          )}
        </div>
        {lista.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">{dados.titulos.length ? "Nenhuma conta nesta etapa." : "Nenhuma conta lançada ainda."}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
                  {colunaPagar && (
                    <th className="w-8 py-2 pr-2 font-medium">
                      <input
                        type="checkbox"
                        aria-label={receber ? "Marcar todas as contas que podem ser recebidas" : "Marcar todas as contas que podem ser pagas"}
                        className="h-4 w-4 accent-emerald-700"
                        checked={pagaveis.length > 0 && pagaveis.every((t) => sel.has(t.id))}
                        onChange={(e) => setSel(e.target.checked ? new Set(pagaveis.map((t) => t.id)) : new Set())}
                      />
                    </th>
                  )}
                  <th className="py-2 pr-3 font-medium">Vencimento</th>
                  <th className="py-2 pr-3 font-medium">Conta</th>
                  <th className="py-2 pr-3 font-medium">Competência</th>
                  <th className="py-2 pr-3 text-right font-medium">Valor</th>
                  <th className="py-2 pr-3 font-medium">Etapa</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {lista.map((t) => (
                  <LinhaTitulo
                    papel={dados.papel}
                    key={t.id}
                    t={t}
                    entidadeId={entidadeId}
                    editar={() => setForm(t)}
                    colunaPagar={colunaPagar}
                    marcado={sel.has(t.id)}
                    alternar={() => alternar(t.id)}
                    receber={receber}
                    podeCobrar={dados.podeLancar}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
      {modo !== "caixa" && recorrentes && <Recorrentes series={recorrentes.series} podeParar={recorrentes.podeParar} entidadeId={entidadeId} />}
      {modo !== "caixa" && !receber && <AlcadaCard dados={dados} entidadeId={entidadeId} />}
    </div>
  );
}

/** Na conta a receber, "aprovada" quer dizer "a receber". */
const rotuloEtapa = (e: EtapaPagar, receber?: boolean) => (receber && e === "APROVADO" ? "A receber" : receber && e === "PAGO" ? "Recebida" : ROTULO_ETAPA[e]);

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium ${ativo ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900" : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"}`}
    >
      {children}
    </button>
  );
}

function LinhaTitulo({
  t,
  entidadeId,
  editar,
  papel,
  colunaPagar,
  marcado,
  alternar,
  receber,
  podeCobrar,
}: {
  t: Titulo;
  entidadeId?: string;
  editar: () => void;
  papel: string;
  colunaPagar: boolean;
  marcado: boolean;
  alternar: () => void;
  receber?: boolean;
  podeCobrar?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const rodar = (ev: EventoPagar) =>
    start(async () => {
      let motivo: string | undefined;
      if (ev === "rejeitar" || ev === "cancelar") {
        const dito = await pedirTexto(
          ev === "rejeitar"
            ? { titulo: `Rejeitar "${t.descricao}"?`, texto: "A conta volta ao escritório com o motivo.", campo: "Motivo", acao: "Rejeitar", perigo: true }
            : { titulo: `Cancelar a conta "${t.descricao}"?`, campo: "Motivo", acao: "Cancelar a conta", perigo: true },
        );
        if (!dito) return;
        motivo = dito;
      }
      let r = await acaoTitulo(t.id, ev, { motivo }, entidadeId);
      if (!r.ok && r.precisa2fa) {
        const codigo = await pedirCodigo2fa(`"${t.descricao}" está acima do limite de valor e precisa do código.`);
        if (!codigo) return;
        r = await acaoTitulo(t.id, ev, { motivo, codigo2fa: codigo }, entidadeId);
      }
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(r.etapa ? `Conta agora: ${ROTULO_ETAPA[r.etapa as EtapaPagar]}.` : "Feito.");
      router.refresh();
    });
  const vencido = t.vencimento && t.vencimento < hoje() && !["PAGO", "CONCILIADO", "CANCELADO"].includes(t.etapa);
  const diasAtraso = vencido ? Math.round((Date.parse(hoje()) - Date.parse(t.vencimento!)) / 86_400_000) : 0;
  const estornar = (movimentoId: string) =>
    start(async () => {
      const motivo = await pedirTexto({ titulo: `Estornar o ${receber ? "recebimento" : "pagamento"} de "${t.descricao}"?`, campo: "Motivo", dica: "Ex.: lançado errado.", acao: "Estornar", perigo: true });
      if (!motivo) return;
      const r = await estornarBaixa(movimentoId, motivo, entidadeId);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(receber ? "Recebimento estornado." : "Pagamento estornado.");
      router.refresh();
    });
  const ultimaEstornavel = [...t.baixas].reverse().find((b) => !b.conciliado);
  const devido = t.cobranca?.devido;
  const pix = t.cobranca?.pix;
  const cobradas = t.cobranca?.feitas.filter((f) => f.canal !== "PULADO").sort((a, b) => a.em.localeCompare(b.em)) ?? [];
  const cobrarPasso = (canal: "WHATSAPP" | "EMAIL" | "PULADO") =>
    start(async () => {
      // Abre o WhatsApp antes de esperar o servidor: depois do await o navegador bloqueia a janela.
      if (canal === "WHATSAPP" && devido?.whatsapp) window.open(devido.whatsapp, "_blank", "noopener");
      const r = canal === "EMAIL" ? await cobrarPorEmail(t.id, entidadeId) : await registrarCobranca(t.id, devido!.passo, canal, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(canal === "PULADO" ? "Passo pulado." : canal === "EMAIL" ? `E-mail enviado para ${devido!.email}.` : "Cobrança registrada.");
      router.refresh();
    });
  return (
    <tr className={`border-b border-slate-100 align-top dark:border-slate-800 ${marcado ? "bg-emerald-50/60 dark:bg-emerald-950/20" : ""}`}>
      {colunaPagar && (
        <td className="py-2 pr-2">
          {t.podePagar && <input type="checkbox" aria-label={`${receber ? "Receber" : "Pagar"} ${t.descricao}`} className="h-4 w-4 accent-emerald-700" checked={marcado} onChange={alternar} />}
        </td>
      )}
      <td className={`py-2 pr-3 tabular-nums ${vencido ? "font-semibold text-rose-700 dark:text-rose-400" : ""}`}>
        {brDate(t.vencimento)}
        {diasAtraso > 0 && <div className="text-xs font-normal">atrasada {diasAtraso === 1 ? "1 dia" : `${diasAtraso} dias`}</div>}
      </td>
      <td className="py-2 pr-3">
        <div className="font-medium">
          {t.descricao}
          {t.reembolso && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-800 dark:bg-amber-950 dark:text-amber-300">reembolsar a {t.reembolso}</span>}
          {t.repeticao && <span className="ml-2 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-600 dark:bg-slate-800 dark:text-slate-300">repete · {t.repeticao}º mês</span>}
        </div>
        <div className="text-xs text-slate-500">
          {[t.contraparte, t.documentoNumero && `doc. ${t.documentoNumero}`].filter(Boolean).join(" · ") || (receber ? "sem cliente" : "sem fornecedor")}
          {t.rateios.length > 1 && ` · rateio em ${t.rateios.length}`}
        </div>
        {t.etapa === "REJEITADO" && t.rejeitadoMotivo && <div className="text-xs text-rose-700 dark:text-rose-400">Rejeitada: {t.rejeitadoMotivo}</div>}
        {t.etapa === "CANCELADO" && t.canceladoMotivo && <div className="text-xs text-slate-500">Cancelada: {t.canceladoMotivo}</div>}
        {cobradas.length > 0 && (
          <div className="text-xs text-slate-500">
            cobrada {cobradas.length}× · última em {brDate(cobradas[cobradas.length - 1].em)}, por {cobradas[cobradas.length - 1].canal === "EMAIL" ? "e-mail" : "WhatsApp"}
          </div>
        )}
        {devido && (
          <div className="mt-1 text-xs text-amber-800 dark:text-amber-300">
            Cobrar hoje: {devido.passo < 0 ? `lembrete, vence em ${-devido.dias} dia${devido.dias === -1 ? "" : "s"}` : `${devido.dias} dia${devido.dias === 1 ? "" : "s"} de atraso`}
            {!devido.whatsapp && !devido.email && (
              <>
                {" · "}
                <a className="underline" href="/clinic/financeiro?aba=cadastros">
                  contato sem celular com DDD nem e-mail
                </a>
              </>
            )}
          </div>
        )}
      </td>
      <td className="py-2 pr-3 text-xs">
        {monthLabel(t.competencia)}
        {t.meses > 1 && ` a ${monthLabel(mesMais(t.competencia, t.meses - 1))} (${t.meses}×)`}
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">
        {formatBRL(t.valorCentavos)}
        {t.baixas.length > 0 && t.faltaCentavos > 0 && <div className="text-xs text-amber-700 dark:text-amber-400">falta {formatBRL(t.faltaCentavos)}</div>}
        {t.baixas.map((b) => (
          <div key={b.id} className="text-[11px] text-slate-500">
            {receber ? "recebido" : "pago"} {formatBRL(b.pagoCentavos)} em {brDate(b.data)} · {b.contaBancaria}
            {b.conciliado && " · conciliado"}
            <ComprovanteBaixa movimentoId={b.id} comprovante={b.comprovante} podeAnexar={["SOCIO", "ANALISTA", "GESTOR"].includes(papel)} entidadeId={entidadeId} />
          </div>
        ))}
      </td>
      <td className="py-2 pr-3">
        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${TOM[t.etapa]}`}>{rotuloEtapa(t.etapa, receber)}</span>
        {t.aprovacaoRegra === "ALCADA" && <div className="mt-0.5 text-[11px] text-slate-500">pela alçada</div>}
      </td>
      <td className="py-2 text-right whitespace-nowrap">
        {pending && <Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" aria-hidden />}
        {t.editavel && (
          <button type="button" className={`${link} mr-3`} onClick={editar} disabled={pending}>
            {t.etapa === "REJEITADO" ? "Corrigir" : "Editar"}
          </button>
        )}
        {t.podeEstornar && ultimaEstornavel && (
          <button type="button" className={`${link} ml-3 text-rose-700 dark:text-rose-400`} disabled={pending} onClick={() => estornar(ultimaEstornavel.id)}>
            {receber ? "Estornar recebimento" : "Estornar pagamento"}
          </button>
        )}
        {podeCobrar && pix && (
          <button type="button" className={`${link} ml-3`} onClick={() => navigator.clipboard.writeText(pix).then(() => toast.success(`Pix de ${formatBRL(t.faltaCentavos)} copiado.`), () => toast.error("O navegador não deixou copiar."))}>
            Copiar Pix
          </button>
        )}
        {devido && podeCobrar && devido.whatsapp && (
          <button type="button" className={`${link} ml-3 text-emerald-700 dark:text-emerald-400`} disabled={pending} onClick={() => cobrarPasso("WHATSAPP")}>
            Cobrar no WhatsApp
          </button>
        )}
        {devido && podeCobrar && devido.email && (
          <button
            type="button"
            className={`${link} ml-3 text-emerald-700 dark:text-emerald-400`}
            disabled={pending}
            onClick={async () => (await confirmar({ titulo: `Enviar a cobrança para ${devido.email}?`, texto: devido.mensagem, acao: "Enviar" })) && cobrarPasso("EMAIL")}
          >
            Cobrar por e-mail
          </button>
        )}
        {devido && podeCobrar && (
          <button type="button" className={`${link} ml-3`} disabled={pending} onClick={() => cobrarPasso("PULADO")}>
            Pular
          </button>
        )}
        {t.acoes
          .filter((a) => a !== "corrigir")
          .map((a) => (
            <button key={a} type="button" className={`${link} ml-3 ${a === "cancelar" || a === "rejeitar" ? "text-rose-700 dark:text-rose-400" : ""}`} disabled={pending} onClick={() => rodar(a)}>
              {a === "enviar_aprovacao" ? (papel === "GESTOR" ? "Aprovar" : "Enviar") : ROTULO_EVENTO[a]}
            </button>
          ))}
      </td>
    </tr>
  );
}

// ───────────── Formulário ─────────────

type Linha = { contaId: string; centroCustoId: string; modo: "bp" | "valor"; txt: string };

function TituloForm({ dados, entidadeId, inicial, documento, fechar }: { dados: Dados; entidadeId?: string; inicial: Titulo | null; documento?: DocCaixa | null; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Conta nova a partir de documento da caixa: vem com o que foi lido (B3).
  const sug = !inicial ? (documento?.sugestao ?? null) : null;
  const receber = dados.natureza === "RECEBER";
  const [descricao, setDescricao] = useState(inicial?.descricao ?? sug?.descricao ?? "");
  const [contraparteId, setContraparteId] = useState(inicial?.contraparteId ?? sug?.contraparteId ?? "");
  const [doc, setDoc] = useState(inicial?.documentoNumero ?? sug?.documentoNumero ?? "");
  const [emissao, setEmissao] = useState(inicial?.dataEmissao ?? sug?.emissao ?? hoje());
  const [vencimento, setVencimento] = useState(inicial?.vencimento ?? sug?.vencimento ?? hoje());
  const [forma, setForma] = useState(inicial?.forma ?? (sug ? (sug.forma ?? "PIX") : receber ? "PIX" : "BOLETO"));
  // Forma escolhida à mão (ou lida do documento) não é trocada pela padrão do contato (2b).
  const [formaMexida, setFormaMexida] = useState(!!sug);
  const [reembolsoId, setReembolsoId] = useState(inicial?.reembolsoContraparteId ?? "");
  // Cartão (2d): só os ativos com os dias; o vencimento passa a ser o da fatura.
  const cartoesAtivos = dados.cartoes.filter((c) => c.ativo && c.fechamentoDia && c.vencimentoDia);
  const [cartaoId, setCartaoId] = useState(inicial?.cartaoId ?? "");
  const [linhaDig, setLinhaDig] = useState(inicial?.linhaDigitavel ?? sug?.linhaDigitavel ?? "");
  const [valorTxt, setValorTxt] = useState(inicial ? reaisTxt(inicial.valorCentavos) : sug?.valorCentavos ? reaisTxt(sug.valorCentavos) : "");
  const [competencia, setCompetencia] = useState(inicial?.competencia ?? sug?.competencia ?? hoje().slice(0, 7));
  const [meses, setMeses] = useState(inicial?.meses ?? 1);
  const [padrao, setPadrao] = useState(false);
  const [repetir, setRepetir] = useState(false);
  const [repetirAte, setRepetirAte] = useState("");
  // Baixa no próprio formulário: a conta já foi paga.
  const [jaPago, setJaPago] = useState(false);
  const [pagoData, setPagoData] = useState(hoje());
  const [pagoConta, setPagoConta] = useState(dados.contasBancarias[0]?.id ?? "");
  const [pagoTxt, setPagoTxt] = useState("");
  const cartao = !receber && forma === "CARTAO_CREDITO" ? cartoesAtivos.find((c) => c.id === cartaoId) : undefined;
  const venc = cartao ? (vencimentoFatura(emissao, cartao.fechamentoDia!, cartao.vencimentoDia!) ?? vencimento) : vencimento;
  const podeJaPago = !inicial && !cartao && !receber && dados.pagamentoDisponivel && dados.contasBancarias.length > 0;
  const repeticao = repetir && repetirAte ? datasRecorrencia({ vencimento: venc, emissao, competencia, ate: repetirAte }) : null;
  const [linhas, setLinhas] = useState<Linha[]>(
    inicial?.rateios.length
      ? inicial.rateios.map((r) => ({
          contaId: r.contaId,
          centroCustoId: r.centroCustoId ?? "",
          modo: r.bp == null ? "valor" : "bp",
          txt: r.bp == null ? reaisTxt(r.valorCentavos) : pctTxt(r.bp),
        }))
      : [{ contaId: "", centroCustoId: "", modo: "bp", txt: "100" }],
  );

  const total = lerReais(valorTxt);
  const entrada = linhas.map((l) => ({
    conta: l.contaId,
    centro: l.centroCustoId || null,
    bp: l.modo === "bp" ? lerPct(l.txt) : null,
    valor: l.modo === "valor" ? lerReais(l.txt) : null,
  }));
  const invalida = entrada.findIndex((l, i) => (linhas[i].modo === "bp" ? l.bp == null : l.valor == null));
  const previa = total && invalida < 0 ? previaRateio(total, entrada) : null;
  const porMes = previa?.ok && total ? dividir(total, Array(meses).fill(1)) : null;

  const muda = (i: number, p: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  // Conta nova com uma linha ainda sem conta: sugere pela descrição e pelo fornecedor; só aplica no clique.
  const fornecedorNome = dados.contrapartes.find((c) => c.id === contraparteId)?.nome ?? "";
  const codigoSugerido = !inicial && linhas.length === 1 && !linhas[0].contaId ? suggestChartCode(`${descricao} ${fornecedorNome}`, receber ? "R" : "P", dados.contas) : null;
  const sugerida = codigoSugerido ? dados.contas.find((c) => c.codigo === codigoSugerido) : undefined;
  /** Ao escolher a conta da 1ª linha, o rateio padrão dela vem pronto (energia 70/30). */
  const escolherConta = (i: number, contaId: string) => {
    const modelo = dados.modelos[contaId];
    if (i === 0 && linhas.length === 1 && modelo?.length && rateioPadraoQuebrado(modelo, new Set(dados.contas.map((c) => c.id)), new Set(dados.centros.map((c) => c.id)))) {
      toast.warning("O rateio padrão desta conta usa centro ou conta desativada: ajuste em Cadastros › Rateio padrão.");
    } else if (i === 0 && linhas.length === 1 && modelo?.length) {
      setLinhas(
        modelo.map((m) => ({
          contaId: m.contaId,
          centroCustoId: m.centroCustoId ?? "",
          modo: m.bp == null ? "valor" : "bp",
          txt: m.bp == null ? reaisTxt(m.valor ?? 0) : pctTxt(m.bp),
        })),
      );
      toast.message("Rateio padrão desta conta aplicado.");
      return;
    }
    muda(i, { contaId });
  };
  /** Contato com padrão (1f): só na conta nova com a 1ª linha ainda sem conta; nada que você escolheu é trocado. */
  const escolherContato = (id: string) => {
    setContraparteId(id);
    const contato = dados.contrapartes.find((c) => c.id === id);
    if (!inicial && !formaMexida && contato?.formaPadrao) setForma(contato.formaPadrao);
    const p = contato?.padrao;
    if (inicial || !p || linhas.length !== 1 || linhas[0].contaId) return;
    if (p.quebrado) return void toast.warning("A conta ou o centro padrão deste contato foi desativado: ajuste em Cadastros › Contrapartes.");
    if (p.contaId && dados.modelos[p.contaId]?.length) return escolherConta(0, p.contaId);
    if (p.contaId || p.centroId) muda(0, { contaId: p.contaId ?? "", centroCustoId: linhas[0].centroCustoId || (p.centroId ?? "") });
  };

  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!total) return toast.error("Valor no formato 1.234,56.");
    if (invalida >= 0) return toast.error(`Linha ${invalida + 1} do rateio: percentual ou valor inválido.`);
    if (previa && !previa.ok) return toast.error(previa.erro);
    if (repetir && !repetirAte) return toast.error("Escolha até que mês a conta se repete.");
    if (repeticao && !repeticao.ok) return toast.error(repeticao.erro);
    const input: TituloInput = {
      id: inicial?.id,
      descricao,
      contraparteId: contraparteId || null,
      reembolsoContraparteId: reembolsoId || null,
      natureza: dados.natureza,
      documentoNumero: doc || null,
      dataEmissao: emissao,
      vencimento: venc,
      forma,
      cartaoId: cartao?.id ?? null,
      linhaDigitavel: linhaDig || null,
      valorCentavos: total,
      competenciaInicio: competencia,
      meses,
      linhas: entrada.map((l) => ({ contaId: l.conta, centroCustoId: l.centro, bp: l.bp, valor: l.valor })),
      salvarComoPadrao: padrao,
      documentoId: documento?.id ?? null,
      repetirAte: !inicial && repetir ? repetirAte : null,
    };
    const pago = jaPago && podeJaPago ? (pagoTxt.trim() ? lerReais(pagoTxt) : total) : null;
    if (jaPago && podeJaPago && !pago) return toast.error("Valor pago no formato 1.234,56.");
    start(async () => {
      if (pago) {
        const r = await lancarJaPago(input, { data: pagoData, contaBancariaId: pagoConta, pagoCentavos: pago }, entidadeId);
        if (!r.ok) return void toast.error(r.error);
        if (r.pago) toast.success("Conta lançada, aprovada e paga.");
        else toast.warning(r.aviso ?? "Conta lançada.");
        fechar();
        router.refresh();
        return;
      }
      const r = await salvarTitulo(input, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      if (r.aviso) toast.info(r.aviso);
      const n = repeticao?.ok ? repeticao.datas.length : 1;
      toast.success(
        receber
          ? inicial
            ? "Conta a receber corrigida."
            : n > 1
              ? `${n} contas a receber lançadas, uma por mês.`
              : "Conta a receber lançada."
          : inicial
          ? "Conta corrigida (em rascunho)."
          : n > 1
            ? `${n} contas lançadas em rascunho, uma por mês. Use Enviar em cada uma para seguir à aprovação.`
            : documento
              ? "Documento virou conta em rascunho."
              : "Conta lançada em rascunho. Use Enviar para seguir à aprovação.",
      );
      fechar();
      router.refresh();
    });
  };

  return (
    <form id="form-conta" onSubmit={salvar} className="mt-4 scroll-mt-24 space-y-4 rounded-xl bg-slate-50 p-4 dark:bg-white/5">
      {documento && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Do documento{" "}
          {documento.url ? (
            <a href={documento.url} target="_blank" rel="noreferrer" className="font-medium underline">
              {documento.nome}
            </a>
          ) : (
            <span className="font-medium">{documento.nome}</span>
          )}
          . Confira os dados lidos, escolha a conta do plano e salve.
          {documento.extraido?.emissorCnpj && !sug?.contraparteId && ` Fornecedor com CNPJ ${documento.extraido.emissorCnpj} ainda não cadastrado (aba Cadastros).`}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <Rotulo texto="Descrição" className="sm:col-span-2">
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Energia — dezembro" className={campo} required />
        </Rotulo>
        <Rotulo texto={receber ? "Cliente" : "Fornecedor"}>
          <select value={contraparteId} onChange={(e) => escolherContato(e.target.value)} className={campo}>
            <option value="">—</option>
            {dados.contrapartes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome} ({c.tipo})
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo texto="Nº do documento">
          <input value={doc} onChange={(e) => setDoc(e.target.value)} className={campo} />
        </Rotulo>
        <Rotulo texto="Valor (R$)">
          <input value={valorTxt} onChange={(e) => setValorTxt(e.target.value)} inputMode="decimal" placeholder="1.000,00" className={campo} required />
        </Rotulo>
        <Rotulo texto="Emissão">
          <input type="date" value={emissao} onChange={(e) => setEmissao(e.target.value)} className={campo} />
        </Rotulo>
        <Rotulo texto="Vencimento">
          <input type="date" value={venc} onChange={(e) => setVencimento(e.target.value)} disabled={!!cartao} title={cartao ? "Vencimento da fatura do cartão" : undefined} className={campo} />
        </Rotulo>
        <Rotulo texto="Forma de pagamento">
          <select
            value={forma}
            onChange={(e) => {
              setForma(e.target.value);
              setFormaMexida(true);
            }}
            className={campo}
          >
            {FORMAS.map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </Rotulo>
        {!receber && forma === "CARTAO_CREDITO" && (cartoesAtivos.length > 0 || cartaoId) && (
          <Rotulo texto="Cartão">
            <select value={cartaoId} onChange={(e) => setCartaoId(e.target.value)} className={campo}>
              <option value="">— não é cartão da empresa</option>
              {cartoesAtivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.apelido} (fecha dia {c.fechamentoDia})
                </option>
              ))}
            </select>
          </Rotulo>
        )}
        {!receber && (dados.reembolsaveis.length > 0 || reembolsoId) && (
          <Rotulo texto="Paga por (reembolsar a)">
            <select
              value={reembolsoId}
              onChange={(e) => {
                setReembolsoId(e.target.value);
                // Reembolso costuma voltar por PIX ao sócio ou funcionário.
                if (e.target.value && !formaMexida) setForma("PIX");
              }}
              className={campo}
            >
              <option value="">— a empresa paga</option>
              {dados.reembolsaveis.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </Rotulo>
        )}
        {forma === "BOLETO" && !receber && (
          <Rotulo texto="Linha digitável (opcional)" className="sm:col-span-4">
            <input value={linhaDig} onChange={(e) => setLinhaDig(e.target.value)} inputMode="numeric" className={campo} />
          </Rotulo>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Competência</legend>
        <div className="flex flex-wrap items-end gap-3">
          <Rotulo texto="A partir de">
            <input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} className={campo} />
          </Rotulo>
          <Rotulo texto="Dividir em (meses)">
            <input type="number" min={1} max={60} value={meses} onChange={(e) => setMeses(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} className={`${campo} w-24`} />
          </Rotulo>
          <span className="flex gap-2 pb-2">
            {[
              [1, "No mês"],
              [12, "Anual (IPTU, seguro, licença)"],
            ].map(([n, r]) => (
              <button key={n} type="button" className={link} onClick={() => setMeses(n as number)}>
                {r}
              </button>
            ))}
          </span>
        </div>
        {porMes && meses > 1 && (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {formatBRL(Math.min(...porMes))}
            {Math.min(...porMes) !== Math.max(...porMes) && ` a ${formatBRL(Math.max(...porMes))}`} por mês na DRE, de {monthLabel(competencia)} a{" "}
            {monthLabel(mesMais(competencia, meses - 1))}. O pagamento segue o vencimento.
          </p>
        )}
      </fieldset>

      {!inicial && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Repetição</legend>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={repetir} onChange={(e) => setRepetir(e.target.checked)} /> Repetir todo mês
            </label>
            {repetir && (
              <Rotulo texto="Até (mês do vencimento)">
                <input type="month" value={repetirAte} min={venc.slice(0, 7)} onChange={(e) => setRepetirAte(e.target.value)} className={campo} />
              </Rotulo>
            )}
          </div>
          {repeticao && (
            <p className={`text-xs ${repeticao.ok ? "text-slate-600 dark:text-slate-400" : "text-rose-700 dark:text-rose-400"}`}>
              {repeticao.ok
                ? `${repeticao.datas.length} contas iguais, vencendo de ${brDate(repeticao.datas[0].vencimento)} a ${brDate(repeticao.datas[repeticao.datas.length - 1].vencimento)}. A linha digitável fica só na primeira.`
                : repeticao.erro}
            </p>
          )}
        </fieldset>
      )}

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Rateio</legend>
        <p className="text-xs text-slate-500">Digite % ou R$ em cada linha. Linhas em R$ ficam fixas; as em % dividem o resto.</p>
        {sugerida && (
          <button type="button" className={`${link} block`} onClick={() => escolherConta(0, sugerida.id)}>
            Sugestão pelas palavras-chave: {sugerida.codigo} · {sugerida.nome} (usar)
          </button>
        )}
        {linhas.map((l, i) => {
          const r = previa?.ok ? previa.linhas[i] : null;
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select aria-label={`Conta do plano, linha ${i + 1}`} value={l.contaId} onChange={(e) => escolherConta(i, e.target.value)} className={`${campo} w-64`} required>
                <option value="">Conta do plano…</option>
                {dados.contas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo} · {c.nome}
                  </option>
                ))}
              </select>
              <select aria-label={`Centro de custo, linha ${i + 1}`} value={l.centroCustoId} onChange={(e) => muda(i, { centroCustoId: e.target.value })} className={`${campo} w-56`}>
                <option value="">Sem centro de custo</option>
                {dados.centros.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caminho}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs">
                <input
                  aria-label={`Percentual, linha ${i + 1}`}
                  value={l.modo === "bp" ? l.txt : r && total ? pctTxt(Math.round((r.valorFinal / total) * 10000)) : ""}
                  onChange={(e) => muda(i, { modo: "bp", txt: e.target.value })}
                  inputMode="decimal"
                  className={`${campo} w-20 text-right ${l.modo === "bp" ? "" : "text-slate-400"}`}
                />
                %
              </label>
              <label className="flex items-center gap-1 text-xs">
                R$
                <input
                  aria-label={`Valor, linha ${i + 1}`}
                  value={l.modo === "valor" ? l.txt : r ? reaisTxt(r.valorFinal) : ""}
                  onChange={(e) => muda(i, { modo: "valor", txt: e.target.value })}
                  inputMode="decimal"
                  className={`${campo} w-28 text-right ${l.modo === "valor" ? "" : "text-slate-400"}`}
                />
              </label>
              {linhas.length > 1 && (
                <button type="button" aria-label={`Tirar linha ${i + 1}`} className={link} onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className={link} onClick={() => setLinhas((ls) => [...ls, { contaId: ls[0]?.contaId ?? "", centroCustoId: "", modo: "bp", txt: "" }])}>
            + linha de rateio
          </button>
          {linhas.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={padrao} onChange={(e) => setPadrao(e.target.checked)} /> Usar este rateio como padrão da conta da 1ª linha
            </label>
          )}
        </div>
        <p role="status" className={`text-xs ${previa && !previa.ok ? "text-rose-700 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {!total ? "Informe o valor da conta." : invalida >= 0 ? `Linha ${invalida + 1}: digite o percentual ou o valor.` : previa && !previa.ok ? previa.erro : "Rateio fecha no centavo."}
        </p>
      </fieldset>

      {podeJaPago && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Pagamento</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={jaPago} onChange={(e) => setJaPago(e.target.checked)} /> Esta conta já foi paga
          </label>
          {jaPago && (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Rotulo texto="Pago em">
                  <input type="date" value={pagoData} max={hoje()} onChange={(e) => setPagoData(e.target.value)} className={campo} />
                </Rotulo>
                <Rotulo texto="Saiu da conta">
                  <select value={pagoConta} onChange={(e) => setPagoConta(e.target.value)} className={campo}>
                    {dados.contasBancarias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.apelido}
                      </option>
                    ))}
                  </select>
                </Rotulo>
                <Rotulo texto="Valor pago (R$)">
                  <input value={pagoTxt} onChange={(e) => setPagoTxt(e.target.value)} inputMode="decimal" placeholder={total ? reaisTxt(total) : "igual ao da conta"} className={`${campo} w-32`} />
                </Rotulo>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                A conta é enviada na hora. Se a alçada ou a gestão aprovarem, o pagamento entra junto; se ficar aguardando aprovação, registre o pagamento depois pelo Pagar.
                {repetir && " Só a primeira conta da repetição recebe este pagamento."}
              </p>
            </>
          )}
        </fieldset>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || !previa?.ok} className={botao}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {inicial ? "Salvar correção" : jaPago && podeJaPago ? "Lançar e registrar o pagamento" : receber ? "Lançar a receber" : "Lançar em rascunho"}
        </button>
        <button type="button" className={link} onClick={fechar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// ───────────── Alçada ─────────────

function AlcadaCard({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const a = dados.alcada;
  const [ate, setAte] = useState(reaisTxt(a.aprovaSozinhoAteCentavos));
  const [conhecida, setConhecida] = useState(a.soContraparteConhecida);
  const [dfa, setDfa] = useState(reaisTxt(a.exige2faAcimaCentavos));
  const [socio, setSocio] = useState(a.socioAprova);
  if (!dados.podeConfigurarAlcada) return null;
  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    let c1: number, c2: number;
    try {
      c1 = ate.trim() ? toCentavos(ate) : 0;
      c2 = toCentavos(dfa);
    } catch {
      return void toast.error("Valores no formato 1.234,56.");
    }
    start(async () => {
      const r = await salvarAlcada({ aprovaSozinhoAteCentavos: c1, soContraparteConhecida: conhecida, exige2faAcimaCentavos: c2, socioAprova: socio }, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Alçada salva.");
      router.refresh();
    });
  };
  return (
    <section className={card}>
      <h3 className="text-base font-semibold">Alçada de aprovação</h3>
      <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
        Até o valor abaixo, a conta enviada é aprovada pelo sistema (o motivo fica no histórico). Acima, a gestão aprova no Financeiro ou pelo celular, em
        /clinic/financeiro/aprovar. Acima do limite de segurança, a aprovação pede o código do app de verificação.
      </p>
      <form onSubmit={salvar} className="mt-3 flex flex-wrap items-end gap-3">
        <Rotulo texto="Aprova sozinho até (R$)">
          <input value={ate} onChange={(e) => setAte(e.target.value)} inputMode="decimal" className={`${campo} w-32`} />
        </Rotulo>
        <label className="flex items-center gap-2 pb-2 text-xs text-slate-600 dark:text-slate-400">
          <input type="checkbox" checked={conhecida} onChange={(e) => setConhecida(e.target.checked)} /> só fornecedor já aprovado antes
        </label>
        <Rotulo texto="Pede código acima de (R$)">
          <input value={dfa} onChange={(e) => setDfa(e.target.value)} inputMode="decimal" className={`${campo} w-32`} />
        </Rotulo>
        {dados.papel === "GESTOR" && !dados.semEscritorio && (
          <label className="flex items-center gap-2 pb-2 text-xs text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={socio} onChange={(e) => setSocio(e.target.checked)} /> o escritório pode aprovar por mim
          </label>
        )}
        <button type="submit" disabled={pending} className={botao}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Salvar alçada
        </button>
      </form>
    </section>
  );
}

function Rotulo({ texto, children, className = "" }: { texto: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400 ${className}`}>
      {texto}
      {children}
    </label>
  );
}
