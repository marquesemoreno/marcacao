"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import type { ConciliacaoData } from "@/actions/fin-conciliacao";
import { bloquearSaldo, lancarDespesaDaLinha, liberarSaldo, mexerNaRegra, salvarRegra } from "@/actions/fin-regras";
import { MAX_CONDICOES, OPERADORES_DO_CAMPO, ROTULO_CAMPO, ROTULO_OPERADOR, textoParaRegra, type CampoRegra, type CondicaoRegra, type OperadorRegra } from "@/lib/fin/regras-conciliacao";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { confirmar, pedirTexto } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

type Dados = Extract<ConciliacaoData, { ok: true; vazio: false }>;
type Regra = Dados["regras"][number];

const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const secundario = "inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 disabled:opacity-40 dark:border-slate-600 dark:text-slate-200";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const campo = "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const rotulo = "block text-xs font-medium text-slate-600 dark:text-slate-400";

// ───────────── Bloquear saldo ─────────────

export function BloqueioSaldo({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const b = dados.bloqueio;
  const sugerida = dados.prova?.fechou ? dados.ultimaImportacao?.saldoData ?? null : null;
  const [ate, setAte] = useState(sugerida ?? "");
  if (!b) return null;

  const rodar = (f: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string) =>
    start(async () => {
      const r = await f();
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(ok);
        router.refresh();
      }
    });
  const liberar = async () => {
    const horas = Number(await pedirTexto({ titulo: "Liberar o saldo por quanto tempo?", texto: "O bloqueio volta sozinho no fim do prazo.", campo: "Horas (1 a 24)", tipo: "numero", min: 1, max: 24, inicial: "2", acao: "Continuar" }));
    if (!horas) return;
    const motivo = await pedirTexto({ titulo: `Liberar por ${horas} hora(s)`, campo: "Motivo", dica: "Fica no histórico.", acao: "Liberar" });
    if (!motivo) return;
    rodar(() => liberarSaldo(dados.contaId, { horas, motivo }, entidadeId), "Liberado. O bloqueio volta sozinho no horário.");
  };
  const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <section className={card} aria-labelledby="conc-bloqueio">
      <h2 id="conc-bloqueio" className="flex items-center gap-2 text-base font-semibold">
        {b.ate ? <Lock className="h-4 w-4 text-slate-600" aria-hidden /> : <LockOpen className="h-4 w-4 text-slate-400" aria-hidden />}
        {b.ate ? `Saldo bloqueado até ${brDate(b.ate)}` : "Saldo da conta aberto"}
      </h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {b.ate
          ? "Até essa data nada entra, sai ou é desconciliado nesta conta — o saldo conferido com o banco não muda mais."
          : "Depois que a diferença fecha em zero, bloqueie o saldo: o período conferido fica travado contra lançamento por engano."}
      </p>
      {b.liberadoAte && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          Liberado até {hora(b.liberadoAte)} — {b.liberadoMotivo}.
          {b.podeBloquear && (
            <button type="button" className="ml-2 font-semibold underline disabled:opacity-40" disabled={pending} onClick={() => rodar(() => liberarSaldo(dados.contaId, "encerrar", entidadeId), "Liberação encerrada.")}>
              Encerrar agora
            </button>
          )}
        </p>
      )}
      {(b.podeBloquear || b.podeLiberar) && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {b.podeBloquear && (
            <>
              <label className={rotulo}>
                Bloquear até
                <input type="date" className={`${campo} mt-1 block`} value={ate} max={new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)} onChange={(e) => setAte(e.target.value)} />
              </label>
              <button type="button" className={botao} disabled={pending || !ate} onClick={() => rodar(() => bloquearSaldo(dados.contaId, ate, entidadeId), `Saldo bloqueado até ${brDate(ate)}.`)}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />} {b.ate ? "Mudar bloqueio" : "Bloquear saldo"}
              </button>
            </>
          )}
          {b.ate && b.podeLiberar && !b.liberadoAte && (
            <button type="button" className={secundario} disabled={pending} onClick={liberar}>
              Liberar por algumas horas
            </button>
          )}
          {b.ate && b.podeLiberar && (
            <button
              type="button"
              className={`${link} ml-1 text-rose-700 dark:text-rose-400`}
              disabled={pending}
              onClick={async () => (await confirmar({ titulo: "Tirar o bloqueio desta conta?", texto: "O período conferido volta a aceitar mudanças.", acao: "Desbloquear", perigo: true })) && rodar(() => liberarSaldo(dados.contaId, "desbloquear", entidadeId), "Bloqueio retirado.")}
            >
              Desbloquear
            </button>
          )}
        </div>
      )}
      {sugerida && !b.ate && b.podeBloquear && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">A diferença fechou em zero no dia {brDate(sugerida)}: dá para bloquear até lá.</p>}
    </section>
  );
}

// ───────────── Despesa pela linha ─────────────

export function DespesaDaLinha({
  linha,
  opcoes,
  entidadeId,
  fechar,
}: {
  linha: { id: string; descricao: string | null; valorCentavos: number };
  opcoes: Dados["opcoes"];
  entidadeId?: string;
  fechar: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [contaId, setConta] = useState("");
  const [centroCustoId, setCentro] = useState("");
  const [contraparteId, setForn] = useState("");
  const [descricao, setDescricao] = useState(linha.descricao ?? "");
  const [criar, setCriar] = useState(true);
  const [texto, setTexto] = useState(textoParaRegra(linha.descricao));

  const salvar = () =>
    start(async () => {
      const r = await lancarDespesaDaLinha(
        linha.id,
        { contaId, centroCustoId: centroCustoId || null, contraparteId: contraparteId || null, descricao },
        criar && texto.trim() ? { nome: descricao.trim() || texto.trim(), texto: texto.trim() } : null,
        entidadeId,
      );
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(r.regraCriada ? "Despesa lançada e conciliada. A regra cuida das próximas." : "Despesa lançada e conciliada.");
      if (r.aviso) toast.warning(r.aviso);
      fechar();
      router.refresh();
    });

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Vira uma conta a pagar de {formatBRL(-linha.valorCentavos)}, já paga e conciliada com esta linha.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={rotulo}>
          Conta do plano
          <select className={`${campo} mt-1 w-full`} value={contaId} onChange={(e) => setConta(e.target.value)}>
            <option value="">Escolha…</option>
            {opcoes.contasPlano.map((c) => (
              <option key={c.id} value={c.id}>
                {c.rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className={rotulo}>
          Descrição
          <input className={`${campo} mt-1 w-full`} value={descricao} maxLength={200} onChange={(e) => setDescricao(e.target.value)} />
        </label>
        <label className={rotulo}>
          Centro de custo (opcional)
          <select className={`${campo} mt-1 w-full`} value={centroCustoId} onChange={(e) => setCentro(e.target.value)}>
            <option value="">—</option>
            {opcoes.centros.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </label>
        <label className={rotulo}>
          Fornecedor (opcional)
          <select className={`${campo} mt-1 w-full`} value={contraparteId} onChange={(e) => setForn(e.target.value)}>
            <option value="">—</option>
            {opcoes.contrapartes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
        <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={criar} onChange={(e) => setCriar(e.target.checked)} />
        Criar regra: quando a descrição contém
        <input className="h-8 w-48 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" value={texto} disabled={!criar} onChange={(e) => setTexto(e.target.value)} aria-label="Texto da regra" />
        lançar igual
      </label>
      <div className="flex gap-2">
        <button type="button" className={botao} disabled={pending || !contaId || !descricao.trim()} onClick={salvar}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Lançar despesa
        </button>
        <button type="button" className={secundario} disabled={pending} onClick={fechar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

// ───────────── Regras ─────────────

type CondForm = { campo: CampoRegra; operador: OperadorRegra; texto: string; valor: string; valorAte: string };
const condVazia = (): CondForm => ({ campo: "DESCRICAO", operador: "CONTEM", texto: "", valor: "", valorAte: "" });
const reais = (c?: number) => (c ? formatBRL(c).replace(/^R\$\s*/, "") : "");

export function RegrasConciliacao({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editando, setEditando] = useState<Regra | "nova" | null>(null);
  // Aberta por quem mexe: salvar ou atualizar a tela não fecha a seção.
  const [aberta, setAberta] = useState(false);
  const mexer = (id: string, acao: Parameters<typeof mexerNaRegra>[1]) =>
    start(async () => {
      const r = await mexerNaRegra(id, acao, entidadeId);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });

  return (
    <details className={card} open={aberta || editando !== null} onToggle={(e) => setAberta(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">Regras automáticas ({dados.regras.length})</summary>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        SE a linha do extrato bate com as condições, ENTÃO o Conecta sugere a ação — você confirma. Vale a primeira regra da lista (use as setas para mudar a ordem).
      </p>
      {dados.regras.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {dados.regras.map((r, i) => (
            <li key={r.id} className={`flex flex-wrap items-center gap-2 py-2 ${r.ativa ? "" : "opacity-50"}`}>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.nome}</span>
                <span className="block text-xs text-slate-500">
                  SE {r.resumo} ({r.sentido === "SAIDA" ? "saídas" : r.sentido === "ENTRADA" ? "entradas" : "entradas e saídas"}
                  {r.contaBancariaId ? `, só ${dados.contas.find((c) => c.id === r.contaBancariaId)?.apelido ?? "uma conta"}` : ""}) → {r.acaoRotulo.toLowerCase()}
                  {r.despesa ? `: ${r.despesa.descricao}` : ""}
                </span>
              </span>
              {dados.podeConciliar && (
                <span className="flex items-center gap-2">
                  <button type="button" className={link} disabled={pending || i === 0} onClick={() => mexer(r.id, "subir")} aria-label={`Subir ${r.nome}`}>
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button type="button" className={link} disabled={pending || i === dados.regras.length - 1} onClick={() => mexer(r.id, "descer")} aria-label={`Descer ${r.nome}`}>
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button type="button" className={link} disabled={pending} onClick={() => mexer(r.id, r.ativa ? "desligar" : "ligar")}>
                    {r.ativa ? "Desligar" : "Ligar"}
                  </button>
                  <button type="button" className={link} disabled={pending} onClick={() => setEditando(r)}>
                    Editar
                  </button>
                  <button type="button" className={`${link} text-rose-700 dark:text-rose-400`} disabled={pending} onClick={async () => (await confirmar({ titulo: `Apagar a regra “${r.nome}”?`, acao: "Apagar", perigo: true })) && mexer(r.id, "apagar")} aria-label={`Apagar ${r.nome}`}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {dados.podeConciliar &&
        (editando ? (
          <RegraForm key={editando === "nova" ? "nova" : editando.id} regra={editando === "nova" ? null : editando} dados={dados} entidadeId={entidadeId} fechar={() => setEditando(null)} />
        ) : (
          <button type="button" className={`${secundario} mt-3`} onClick={() => setEditando("nova")}>
            <Plus className="h-4 w-4" aria-hidden /> Nova regra
          </button>
        ))}
    </details>
  );
}

function RegraForm({ regra, dados, entidadeId, fechar }: { regra: Regra | null; dados: Dados; entidadeId?: string; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [nome, setNome] = useState(regra?.nome ?? "");
  const [sentido, setSentido] = useState(regra?.sentido ?? "SAIDA");
  const [juncao, setJuncao] = useState(regra?.juncao ?? "TODAS");
  const [contaBancariaId, setContaBancaria] = useState(regra?.contaBancariaId ?? "");
  const [acao, setAcao] = useState(regra?.acao ?? "TARIFA");
  const [conds, setConds] = useState<CondForm[]>(
    regra?.condicoes.map((c: CondicaoRegra) => ({ campo: c.campo, operador: c.operador, texto: c.texto ?? "", valor: reais(c.centavos), valorAte: reais(c.centavosAte) })) ?? [condVazia()],
  );
  const [contaId, setConta] = useState(regra?.despesa?.contaId ?? "");
  const [centroCustoId, setCentro] = useState(regra?.despesa?.centroCustoId ?? "");
  const [contraparteId, setForn] = useState(regra?.despesa?.contraparteId ?? "");
  const [descricao, setDescricao] = useState(regra?.despesa?.descricao ?? "");

  const mudar = (i: number, p: Partial<CondForm>) =>
    setConds((cs) =>
      cs.map((c, k) => {
        if (k !== i) return c;
        const n = { ...c, ...p };
        if (p.campo && !OPERADORES_DO_CAMPO[p.campo].includes(n.operador)) n.operador = OPERADORES_DO_CAMPO[p.campo][0];
        return n;
      }),
    );

  const salvar = () =>
    start(async () => {
      let condicoes: CondicaoRegra[];
      try {
        condicoes = conds.map((c) =>
          c.campo === "VALOR"
            ? { campo: c.campo, operador: c.operador, centavos: Math.abs(toCentavos(c.valor)), ...(c.operador === "ENTRE" ? { centavosAte: Math.abs(toCentavos(c.valorAte)) } : {}) }
            : { campo: c.campo, operador: c.operador, texto: c.texto },
        );
      } catch {
        toast.error("Valor inválido: use o formato 1.234,56.");
        return;
      }
      const r = await salvarRegra(
        { nome, sentido, juncao, contaBancariaId: contaBancariaId || null, condicoes, acao, despesa: acao === "DESPESA" ? { contaId, centroCustoId: centroCustoId || null, contraparteId: contraparteId || null, descricao } : null },
        regra?.id ?? null,
        entidadeId,
      );
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(regra ? "Regra atualizada." : "Regra criada. As linhas que batem já aparecem como sugestão.");
      fechar();
      router.refresh();
    });

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className={rotulo}>
          Nome
          <input className={`${campo} mt-1 w-full`} value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Tarifas do banco" />
        </label>
        <label className={rotulo}>
          Vale para
          <select className={`${campo} mt-1 w-full`} value={sentido} onChange={(e) => setSentido(e.target.value as typeof sentido)}>
            <option value="SAIDA">Saídas</option>
            <option value="ENTRADA">Entradas</option>
            <option value="AMBOS">Entradas e saídas</option>
          </select>
        </label>
        <label className={rotulo}>
          Conta bancária
          <select className={`${campo} mt-1 w-full`} value={contaBancariaId} onChange={(e) => setContaBancaria(e.target.value)}>
            <option value="">Todas</option>
            {dados.contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.apelido}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset>
        <legend className={rotulo}>
          SE{" "}
          <select className="ml-1 h-7 rounded border border-slate-300 bg-white px-1 text-xs dark:border-slate-700 dark:bg-slate-900" value={juncao} onChange={(e) => setJuncao(e.target.value as typeof juncao)} aria-label="Junção das condições">
            <option value="TODAS">todas as condições</option>
            <option value="QUALQUER">qualquer condição</option>
          </select>
        </legend>
        <div className="mt-1 space-y-2">
          {conds.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select className={campo} value={c.campo} onChange={(e) => mudar(i, { campo: e.target.value as CampoRegra })} aria-label="Campo">
                {(Object.keys(ROTULO_CAMPO) as CampoRegra[]).map((k) => (
                  <option key={k} value={k}>
                    {ROTULO_CAMPO[k]}
                  </option>
                ))}
              </select>
              <select className={campo} value={c.operador} onChange={(e) => mudar(i, { operador: e.target.value as OperadorRegra })} aria-label="Operador">
                {OPERADORES_DO_CAMPO[c.campo].map((o) => (
                  <option key={o} value={o}>
                    {ROTULO_OPERADOR[o]}
                  </option>
                ))}
              </select>
              {c.campo === "VALOR" ? (
                <>
                  <input className={`${campo} w-28`} inputMode="decimal" placeholder="0,00" value={c.valor} onChange={(e) => mudar(i, { valor: e.target.value })} aria-label="Valor" />
                  {c.operador === "ENTRE" && (
                    <>
                      <span className="text-xs">e</span>
                      <input className={`${campo} w-28`} inputMode="decimal" placeholder="0,00" value={c.valorAte} onChange={(e) => mudar(i, { valorAte: e.target.value })} aria-label="Valor final" />
                    </>
                  )}
                </>
              ) : (
                <input
                  className={`${campo} w-56`}
                  value={c.texto}
                  maxLength={120}
                  placeholder={c.campo === "CNPJ_CPF" ? "00.000.000/0000-00" : "TARIFA"}
                  onChange={(e) => mudar(i, { texto: e.target.value })}
                  aria-label="Texto"
                />
              )}
              {conds.length > 1 && (
                <button type="button" className={link} onClick={() => setConds((cs) => cs.filter((_, k) => k !== i))} aria-label="Tirar condição">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
          ))}
        </div>
        {conds.length < MAX_CONDICOES && (
          <button type="button" className={`${link} mt-2`} onClick={() => setConds((cs) => [...cs, condVazia()])}>
            + condição
          </button>
        )}
      </fieldset>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className={rotulo}>
          ENTÃO
          <select className={`${campo} mt-1 w-full`} value={acao} onChange={(e) => setAcao(e.target.value as typeof acao)}>
            <option value="TARIFA">Lançar tarifa</option>
            <option value="DESPESA">Lançar despesa</option>
            <option value="IGNORAR">Ignorar a linha</option>
          </select>
        </label>
        {acao === "DESPESA" && (
          <>
            <label className={rotulo}>
              Conta do plano
              <select className={`${campo} mt-1 w-full`} value={contaId} onChange={(e) => setConta(e.target.value)}>
                <option value="">Escolha…</option>
                {dados.opcoes.contasPlano.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label className={rotulo}>
              Descrição da despesa
              <input className={`${campo} mt-1 w-full`} value={descricao} maxLength={120} onChange={(e) => setDescricao(e.target.value)} />
            </label>
            <label className={rotulo}>
              Centro de custo (opcional)
              <select className={`${campo} mt-1 w-full`} value={centroCustoId ?? ""} onChange={(e) => setCentro(e.target.value)}>
                <option value="">—</option>
                {dados.opcoes.centros.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className={rotulo}>
              Fornecedor (opcional)
              <select className={`${campo} mt-1 w-full`} value={contraparteId ?? ""} onChange={(e) => setForn(e.target.value)}>
                <option value="">—</option>
                {dados.opcoes.contrapartes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {acao === "DESPESA" && sentido !== "SAIDA" && <p className="text-xs text-amber-700 dark:text-amber-400">Regra de despesa vale só para saídas.</p>}
      <div className="flex gap-2">
        <button type="button" className={botao} disabled={pending} onClick={salvar}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {regra ? "Salvar regra" : "Criar regra"}
        </button>
        <button type="button" className={secundario} disabled={pending} onClick={fechar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
