"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, AlertTriangle, FileUp, Loader2 } from "lucide-react";
import { conciliar, desfazerConciliacao, ignorarLinha, importarExtrato, lancarDaLinha, mandarParaEspera, type CasarItem, type ConciliacaoData } from "@/actions/fin-conciliacao";
import { ContaEspera } from "./conta-espera";
import { executarRegras } from "@/actions/fin-regras";
import { formatBRL } from "@/lib/fin/money";
import { confirmar, pedirTexto } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";
import { TransferenciaDaLinha, Transferencias } from "./transferencias";
import { BloqueioSaldo, DespesaDaLinha, RegrasConciliacao } from "./conciliacao-regras";

type Dados = Extract<ConciliacaoData, { ok: true; vazio: false }>;
type Pendente = Dados["pendentes"][number];
/** Confirmar uma sugestão: par (movimento/conta) ou regra. */
type Confirmar = { linhaId: string; tipo: "MOVIMENTO" | "PARCELA" | "REGRA"; alvoId: string; confiancaBp?: number | null; manual?: boolean };

const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const campo = "h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const FORTE = 9000;

const valorCor = (c: number) => (c < 0 ? "text-rose-700 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400");

function lerBase64(f: File): Promise<string> {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => erro(r.error);
    r.readAsDataURL(f);
  });
}

export function ConciliacaoEditor({ dados, entidadeId, basePath }: { dados: Dados; entidadeId?: string; basePath: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const arquivo = useRef<HTMLInputElement>(null);

  const importar = (f: File) =>
    start(async () => {
      if (f.size > 3 * 1024 * 1024) {
        toast.error("Arquivo grande demais (até 3 MB).");
        return;
      }
      const r = await importarExtrato(dados.contaId, f.name, await lerBase64(f), entidadeId);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`${r.novas} ${r.novas === 1 ? "linha nova" : "linhas novas"}${r.repetidas ? ` (${r.repetidas} já estavam)` : ""}.`);
      if (r.bloqueadas) toast.warning(`${r.bloqueadas} ${r.bloqueadas === 1 ? "linha ficou" : "linhas ficaram"} de fora: período com saldo bloqueado.`);
      router.refresh();
    });

  const casar = (itens: Confirmar[]) =>
    start(async () => {
      const pares = itens.filter((i): i is CasarItem => i.tipo !== "REGRA");
      const porRegra = itens.filter((i) => i.tipo === "REGRA").map((i) => ({ linhaId: i.linhaId, regraId: i.alvoId }));
      let feitos = 0;
      const erros: string[] = [];
      for (const r of [pares.length ? await conciliar(pares, entidadeId) : null, porRegra.length ? await executarRegras(porRegra, entidadeId) : null]) {
        if (!r) continue;
        if (!r.ok) erros.push(r.error);
        else {
          feitos += r.feitos;
          erros.push(...r.erros);
        }
      }
      if (feitos) toast.success(feitos === 1 ? "Conciliado." : `${feitos} linhas conciliadas.`);
      for (const e of erros.slice(0, 5)) toast.error(e);
      router.refresh();
    });

  const fortes = dados.pendentes.filter((p) => p.sugestao && p.sugestao.confiancaBp >= FORTE);
  const prova = dados.prova;

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Conta bancária
            <select
              className="mt-1 block h-9 w-60 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              value={dados.contaId}
              onChange={(e) => router.push(`${basePath}?aba=conciliacao&conta=${encodeURIComponent(e.target.value)}`)}
            >
              {dados.contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.apelido}
                  {c.conta ? ` · ${c.conta}` : ""}
                </option>
              ))}
            </select>
          </label>
          {dados.podeConciliar && (
            <div className="flex items-center gap-3">
              <input
                ref={arquivo}
                id="extrato-ofx"
                type="file"
                accept=".ofx,.OFX,application/x-ofx"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) importar(f);
                }}
              />
              <button type="button" className={botao} disabled={pending} onClick={() => arquivo.current?.click()}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileUp className="h-4 w-4" aria-hidden />} Importar extrato (OFX)
              </button>
            </div>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Baixe o extrato no internet banking em formato OFX (Money/Quicken). Reimportar um período que já entrou só traz as linhas novas.
          {dados.ultimaImportacao && ` Último arquivo: ${dados.ultimaImportacao.arquivo ?? "sem nome"}, saldo de ${brDate(dados.ultimaImportacao.saldoData)}.`}
        </p>
      </section>

      <Prova prova={prova} diaria={dados.diaria} saldoInicial={dados.saldoInicial} />
      <BloqueioSaldo key={dados.contaId} dados={dados} entidadeId={entidadeId} />
      <ContaEspera espera={dados.espera} parcelas={dados.candidatos.parcelas} podeConciliar={dados.podeConciliar} entidadeId={entidadeId} />
      <Transferencias key={`transf-${dados.contaId}`} dados={dados.transferencias} contaId={dados.contaId} entidadeId={entidadeId} />

      <section className={card} aria-labelledby="conc-pendentes">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="conc-pendentes" className="text-base font-semibold">
            A conciliar ({dados.pendentes.length})
          </h2>
          {dados.podeConciliar && fortes.length > 0 && (
            <button
              type="button"
              className={botao}
              disabled={pending}
              onClick={() => casar(fortes.map((p) => ({ linhaId: p.id, tipo: p.sugestao!.tipo, alvoId: p.sugestao!.alvoId, confiancaBp: p.sugestao!.confiancaBp })))}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Confirmar {fortes.length} {fortes.length === 1 ? "sugestão forte" : "sugestões fortes"}
            </button>
          )}
        </div>
        {dados.pendentes.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{dados.ultimaImportacao ? "Tudo conciliado nesta conta." : "Importe o extrato para começar."}</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {dados.pendentes.map((l) => (
              <LinhaPendente key={l.id} l={l} dados={dados} pending={pending} casar={casar} entidadeId={entidadeId} />
            ))}
          </ul>
        )}
      </section>

      {dados.b4b && <RegrasConciliacao dados={dados} entidadeId={entidadeId} />}

      {dados.conciliadas.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer text-sm font-semibold">Conciliadas e ignoradas ({dados.conciliadas.length})</summary>
          <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {dados.conciliadas.map((c) => (
              <LinhaFeita key={c.id} c={c} pode={c.status === "IGNORADA" ? dados.podeConciliar : dados.podeDesfazer} entidadeId={entidadeId} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Prova({ prova, diaria, saldoInicial }: { prova: Dados["prova"]; diaria: Dados["diaria"]; saldoInicial: Dados["saldoInicial"] }) {
  if (!prova || prova.diferencaCentavos === null)
    return (
      <section className={card}>
        <p className="text-sm text-slate-600 dark:text-slate-400">Importe o extrato OFX: com o saldo do banco, o Conecta mostra se as contas batem (diferença zero).</p>
      </section>
    );
  const zero = prova.fechou;
  return (
    <section className={`${card} ${zero ? "ring-1 ring-emerald-300 dark:ring-emerald-700/50" : "ring-1 ring-amber-300 dark:ring-amber-700/50"}`} aria-labelledby="conc-prova">
      <h2 id="conc-prova" className="flex items-center gap-2 text-base font-semibold">
        {zero ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden /> : <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden />}
        {zero ? "Diferença zero: o Conecta bate com o banco" : "O Conecta ainda não bate com o banco"}
      </h2>
      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-slate-500">Saldo no banco</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatBRL(prova.saldoBancoCentavos ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Saldo no Conecta</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatBRL(prova.saldoConectaCentavos)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Diferença</dt>
          <dd className={`text-lg font-semibold tabular-nums ${zero ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>{formatBRL(prova.diferencaCentavos ?? 0)}</dd>
        </div>
      </dl>
      {!zero && (
        <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
          {prova.linhasSemLancamento.quantidade > 0 && (
            <li>
              {prova.linhasSemLancamento.quantidade} {prova.linhasSemLancamento.quantidade === 1 ? "linha do extrato" : "linhas do extrato"} sem lançamento ({formatBRL(prova.linhasSemLancamento.somaCentavos)}): concilie abaixo.
            </li>
          )}
          {prova.movimentosSemExtrato.quantidade > 0 && (
            <li>
              {prova.movimentosSemExtrato.quantidade} {prova.movimentosSemExtrato.quantidade === 1 ? "lançamento que não apareceu" : "lançamentos que não apareceram"} no extrato ({formatBRL(prova.movimentosSemExtrato.somaCentavos)}): confira a data ou estorne.
            </li>
          )}
          {prova.linhasIgnoradas.quantidade > 0 && (
            <li>
              {prova.linhasIgnoradas.quantidade} {prova.linhasIgnoradas.quantidade === 1 ? "linha ignorada" : "linhas ignoradas"} ({formatBRL(prova.linhasIgnoradas.somaCentavos)}).
            </li>
          )}
          <li>
            Saldo inicial da conta: {formatBRL(saldoInicial.centavos)} em {brDate(saldoInicial.data)} (Cadastros). Se ele estiver errado, nada fecha.
          </li>
        </ul>
      )}
      {diaria && diaria.dias.length > 0 && <DiaADia diaria={diaria} aberto={!zero} />}
    </section>
  );
}

const contagem = (n: number, um: string, varios: string, centavos: number) => `${n} ${n === 1 ? um : varios} (${formatBRL(centavos)})`;

/** Dia a dia (3b): saldo de fim de dia do banco × do Conecta, no período do último extrato. */
function DiaADia({ diaria, aberto }: { diaria: NonNullable<Dados["diaria"]>; aberto: boolean }) {
  return (
    <details className="mt-4" open={aberto}>
      <summary className="cursor-pointer text-sm font-semibold">Dia a dia</summary>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Saldo no fim de cada dia com movimento, no período do último extrato.
        {diaria.comecouEm ? ` A diferença começou em ${brDate(diaria.comecouEm)} e não voltou a zero.` : " A diferença termina o período em zero."}
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th scope="col" className="py-1.5 pr-3 font-medium">Dia</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Banco</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Conecta</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Diferença</th>
              <th scope="col" className="py-1.5 font-medium">O que entrou no dia sem par</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {diaria.dias.map((d) => {
              const comecou = d.data === diaria.comecouEm;
              const sem = [
                d.linhasSemLancamento.quantidade > 0 && contagem(d.linhasSemLancamento.quantidade, "linha do extrato sem lançamento", "linhas do extrato sem lançamento", d.linhasSemLancamento.somaCentavos),
                d.movimentosSemExtrato.quantidade > 0 && contagem(d.movimentosSemExtrato.quantidade, "lançamento sem extrato", "lançamentos sem extrato", d.movimentosSemExtrato.somaCentavos),
              ].filter(Boolean);
              return (
                <tr key={d.data} className={comecou ? "bg-amber-50 dark:bg-amber-900/20" : undefined}>
                  <td className="py-1.5 pr-3 tabular-nums">
                    {brDate(d.data)}
                    {comecou && <span className="block text-xs font-medium text-amber-800 dark:text-amber-300">a diferença começou aqui</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatBRL(d.bancoCentavos)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatBRL(d.conectaCentavos)}</td>
                  <td className={`py-1.5 pr-3 text-right font-semibold tabular-nums ${d.diferencaCentavos === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                    {formatBRL(d.diferencaCentavos)}
                  </td>
                  <td className="py-1.5 text-xs text-slate-600 dark:text-slate-400">{sem.join(" · ") || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function LinhaPendente({ l, dados, pending, casar, entidadeId }: { l: Pendente; dados: Dados; pending: boolean; casar: (i: Confirmar[]) => void; entidadeId?: string }) {
  const router = useRouter();
  const [ocupado, start] = useTransition();
  const [escolha, setEscolha] = useState("");
  const [despesa, setDespesa] = useState(false);
  const [transf, setTransf] = useState(false);
  const proprias = dados.transferencias.contas;
  const outras = proprias.some((c) => c.id === dados.contaId) ? proprias.filter((c) => c.id !== dados.contaId) : [];
  const s = l.sugestao;
  const saida = l.valorCentavos < 0;
  // À mão: lançamento de mesmo valor, ou conta em aberto (a pagar na saída, a receber na entrada) que cabe no valor.
  const opMov = dados.candidatos.movimentos.filter((m) => m.valorCentavos === l.valorCentavos);
  const opPar = dados.candidatos.parcelas
    .filter((p) => p.natureza === (saida ? "PAGAR" : "RECEBER") && p.faltaCentavos >= Math.abs(l.valorCentavos))
    .sort((a, b) => a.faltaCentavos - b.faltaCentavos);

  const avulso = (tipo: "TARIFA" | "AJUSTE") =>
    start(async () => {
      const desc = await pedirTexto({ titulo: tipo === "TARIFA" ? "Lançar como tarifa" : saida ? "Lançar como saída avulsa" : "Lançar como entrada avulsa", texto: `${brDate(l.data)} · ${formatBRL(l.valorCentavos)}`, campo: "Descrição", inicial: l.descricao ?? "", opcional: true, acao: "Lançar" });
      if (desc === null) return;
      const r = await lancarDaLinha(l.id, tipo, desc, entidadeId);
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Lançado e conciliado.");
        router.refresh();
      }
    });
  const ignorar = () =>
    start(async () => {
      const motivo = await pedirTexto({ titulo: "Deixar esta linha de fora?", texto: `${l.descricao ?? "Linha"} · ${formatBRL(l.valorCentavos)}`, campo: "Motivo", dica: "Ex.: lançada duas vezes pelo banco.", acao: "Deixar de fora" });
      if (!motivo) return;
      const r = await ignorarLinha(l.id, motivo, entidadeId);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });
  const espera = () =>
    start(async () => {
      if (!(await confirmar({ titulo: "Mandar para “Banco a identificar”?", texto: "A linha sai conciliada daqui e fica como pendência até alguém dizer de quem é.", acao: "Mandar" }))) return;
      const r = await mandarParaEspera(l.id, entidadeId);
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Linha na conta Banco a identificar.");
        router.refresh();
      }
    });
  const travado = pending || ocupado || !dados.podeConciliar;

  return (
    <li className="grid gap-2 py-3 md:grid-cols-[6rem_1fr_8rem_minmax(16rem,1.2fr)] md:items-start">
      <span className="text-sm tabular-nums text-slate-600 dark:text-slate-300">{brDate(l.data)}</span>
      <span className="text-sm">
        {l.descricao ?? "—"}
        {l.documento && <span className="block text-xs text-slate-500">doc. {l.documento}</span>}
      </span>
      <span className={`text-sm font-semibold tabular-nums md:text-right ${valorCor(l.valorCentavos)}`}>{formatBRL(l.valorCentavos)}</span>
      <div className="space-y-1.5">
        {s && (
          <div className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-white/5">
            <span className={`mr-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium ${s.confiancaBp >= FORTE ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"}`}>
              {s.confiancaBp >= FORTE ? "forte" : "confira"}
            </span>
            {s.rotulo}
            {dados.podeConciliar && (
              <button type="button" className="ml-2 font-semibold text-emerald-700 hover:underline disabled:opacity-40 dark:text-emerald-400" disabled={travado} onClick={() => casar([{ linhaId: l.id, tipo: s.tipo, alvoId: s.alvoId, confiancaBp: s.confiancaBp }])}>
                Confirmar
              </button>
            )}
          </div>
        )}
        {dados.podeConciliar && (
          <div className="flex flex-wrap items-center gap-2">
            {(opMov.length > 0 || opPar.length > 0) && (
              <>
                <select aria-label="Casar com" className={`${campo} max-w-[15rem]`} value={escolha} onChange={(e) => setEscolha(e.target.value)}>
                  <option value="">{s ? "Outro…" : "Casar com…"}</option>
                  {opMov.length > 0 && (
                    <optgroup label={saida ? "Pagamento já lançado" : "Recebimento já lançado"}>
                      {opMov.map((m) => (
                        <option key={m.id} value={`M:${m.id}`}>
                          {brDate(m.data)} · {m.rotulo}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {opPar.length > 0 && (
                    <optgroup label={saida ? "Pagar conta em aberto" : "Receber conta em aberto"}>
                      {opPar.map((p) => (
                        <option key={p.id} value={`P:${p.id}`}>
                          {p.rotulo} · falta {formatBRL(p.faltaCentavos)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  className={link}
                  disabled={travado || !escolha}
                  onClick={() => casar([{ linhaId: l.id, tipo: escolha.startsWith("M:") ? "MOVIMENTO" : "PARCELA", alvoId: escolha.slice(2), manual: true }])}
                >
                  Casar
                </button>
              </>
            )}
            {saida && dados.b4b && (
              <button type="button" className={link} disabled={travado} onClick={() => { setDespesa((d) => !d); setTransf(false); }} aria-expanded={despesa}>
                Despesa…
              </button>
            )}
            {saida && (
              <button type="button" className={link} disabled={travado} onClick={() => avulso("TARIFA")}>
                Tarifa
              </button>
            )}
            <button type="button" className={link} disabled={travado} onClick={() => avulso("AJUSTE")}>
              {saida ? "Saída avulsa" : "Entrada avulsa"}
            </button>
            {outras.length > 0 && (
              <button type="button" className={link} disabled={travado} onClick={() => { setTransf((t) => !t); setDespesa(false); }} aria-expanded={transf}>
                Transferência…
              </button>
            )}
            <button type="button" className={link} disabled={travado} onClick={espera} title="Não sabe de quem é? Ela espera numa conta à parte e a conciliação segue.">
              Banco a identificar
            </button>
            <button type="button" className={`${link} text-slate-400`} disabled={travado} onClick={ignorar}>
              Ignorar
            </button>
            {ocupado && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
          </div>
        )}
        {despesa && dados.podeConciliar && <DespesaDaLinha linha={l} opcoes={dados.opcoes} entidadeId={entidadeId} fechar={() => setDespesa(false)} />}
        {transf && dados.podeConciliar && <TransferenciaDaLinha linha={l} contas={outras} entidadeId={entidadeId} fechar={() => setTransf(false)} />}
      </div>
    </li>
  );
}

function LinhaFeita({ c, pode, entidadeId }: { c: Dados["conciliadas"][number]; pode: boolean; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <li className="flex flex-wrap items-center gap-3 py-2">
      <span className="w-20 tabular-nums text-slate-500">{brDate(c.data)}</span>
      <span className="min-w-0 flex-1">
        {c.descricao ?? "—"}
        <span className="block text-xs text-slate-500">{c.status === "CONCILIADA" ? `com ${c.com}` : c.com}</span>
      </span>
      <span className={`tabular-nums ${valorCor(c.valorCentavos)}`}>{formatBRL(c.valorCentavos)}</span>
      {pode && (
        <button
          type="button"
          className={link}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await desfazerConciliacao(c.id, entidadeId);
              if (!r.ok) toast.error(r.error);
              else {
                toast.success(c.status === "IGNORADA" ? "Linha voltou para a fila." : "Conciliação desfeita. O pagamento continua lançado.");
                router.refresh();
              }
            })
          }
        >
          {c.status === "IGNORADA" ? "Voltar para a fila" : "Desfazer"}
        </button>
      )}
    </li>
  );
}
