"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  createFilial,
  saveCentroCusto,
  saveChavePix,
  saveContaBancaria,
  saveContraparte,
  setCentroAtivo,
  setContaAtiva,
  setContraparteAtiva,
  type CadastrosData,
} from "@/actions/fin-cadastros";
import {
  ROTULO_TIPO_CENTRO,
  ROTULO_TIPO_CONTA,
  FORMAS_PAGAMENTO,
  ROTULO_TIPO_CONTRAPARTE,
  TIPOS_CENTRO,
  TIPOS_CONTA,
  TIPOS_CONTRAPARTE,
  type TipoCentro,
  type TipoConta,
  type TipoContraparte,
} from "@/lib/fin/cadastros";
import { formatBRL, toCentavos } from "@/lib/fin/money";
import { pctTxt } from "@/lib/fin/rateio";
import { pedirCodigo2fa } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";
import { ImportarContatos } from "./importar-contatos";

type Dados = Extract<CadastrosData, { ok: true }>;
type Res = { ok: true; id?: string } | { ok: false; error: string };

const campo =
  "h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const botao = "inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900";
const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Roda a action, mostra o erro ou o aviso de sucesso e recarrega a tela. */
function useAcao() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const rodar = (fn: () => Promise<Res>, sucesso: string, depois?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(sucesso);
      depois?.();
      router.refresh();
    });
  return { pending, rodar };
}

export function CadastrosEditor({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  return (
    <div className="space-y-5">
      <CentrosCusto dados={dados} entidadeId={entidadeId} />
      <ContasBancarias dados={dados} entidadeId={entidadeId} />
      <ChavePix key={dados.entidade.pixChave ?? ""} dados={dados} entidadeId={entidadeId} />
      <Contrapartes dados={dados} entidadeId={entidadeId} />
      <Filiais dados={dados} entidadeId={entidadeId} />
      <Papeis dados={dados} />
    </div>
  );
}

// ───────────── Chave Pix ─────────────

function ChavePix({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const { pending, rodar } = useAcao();
  const { pixChave, pixNome, nome: empresa } = dados.entidade;
  const [chave, setChave] = useState(pixChave ?? "");
  const [nome, setNome] = useState(pixNome ?? "");
  const salvar = async (): Promise<Res> => {
    const r = await saveChavePix({ chave, nome }, undefined, entidadeId);
    if (r.ok || !r.precisa2fa) return r;
    const codigo = await pedirCodigo2fa("Trocar a chave Pix muda para onde vai o dinheiro das cobranças.");
    return codigo ? saveChavePix({ chave, nome }, codigo, entidadeId) : { ok: false, error: "A chave não foi trocada." };
  };
  return (
    <section className={card}>
      <Cabecalho
        titulo="Chave Pix para receber"
        texto="Com a chave, a cobrança das contas a receber leva o Pix copia e cola com o valor que falta. CNPJ, celular com DDD, e-mail ou chave aleatória; CPF não, porque apareceria na mensagem. Deixe vazia para tirar o Pix das cobranças."
      />
      {dados.podeEditarPix ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            rodar(salvar, chave.trim() ? "Chave Pix salva." : "Chave Pix removida.");
          }}
        >
          <Rotulo texto="Chave Pix">
            <input value={chave} onChange={(e) => setChave(e.target.value)} maxLength={100} autoComplete="off" className={`${campo} w-72 max-w-full`} />
          </Rotulo>
          <Rotulo texto="Nome de quem recebe (até 25 letras)">
            <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={25} placeholder={empresa.slice(0, 25)} className={`${campo} w-60 max-w-full`} />
          </Rotulo>
          <button type="submit" disabled={pending || (chave.trim() === (pixChave ?? "") && nome.trim() === (pixNome ?? ""))} className={botao}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Salvar
          </button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-slate-500">{pixChave ? `${pixChave} · ${pixNome ?? empresa}` : "Nenhuma chave cadastrada."} Só quem faz a cobrança troca esta chave.</p>
      )}
    </section>
  );
}

// ───────────── Centros de custo ─────────────

function CentrosCusto({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const { pending, rodar } = useAcao();
  const [novo, setNovo] = useState<{ paiId: string | null; nome: string; tipo: TipoCentro } | null>(null);
  const [edit, setEdit] = useState<{ id: string; nome: string } | null>(null);
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const lista = dados.centros.filter((c) => mostrarInativos || c.ativo);
  const tipoFilho = (pai: TipoCentro | null): TipoCentro => (!pai ? "EMPRESA" : pai === "EMPRESA" ? "FILIAL" : "SETOR");

  const formNovo = (paiId: string | null) =>
    novo && novo.paiId === paiId ? (
      <form
        className="flex flex-wrap items-center gap-2 py-2"
        style={{ paddingLeft: paiId ? `${((dados.centros.find((c) => c.id === paiId)?.nivel ?? 0) + 1) * 1.25}rem` : 0 }}
        onSubmit={(e) => {
          e.preventDefault();
          rodar(() => saveCentroCusto({ paiId, nome: novo.nome, tipo: novo.tipo }, entidadeId), "Centro de custo criado.", () => setNovo(null));
        }}
      >
        <input autoFocus aria-label="Nome do centro de custo" placeholder="Nome" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} className={`${campo} w-56`} />
        <select aria-label="Tipo do centro de custo" value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value as TipoCentro })} className={campo}>
          {TIPOS_CENTRO.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_CENTRO[t]}
            </option>
          ))}
        </select>
        <button type="submit" disabled={pending || !novo.nome.trim()} className={botao}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Criar
        </button>
        <button type="button" onClick={() => setNovo(null)} className={link}>
          Cancelar
        </button>
      </form>
    ) : null;

  return (
    <section className={card}>
      <Cabecalho titulo="Centros de custo" texto="Em árvore: empresa → filial → setor. O total de uma filial soma os setores dela. Centro não é apagado, fica inativo.">
        <button type="button" onClick={() => setNovo({ paiId: null, nome: "", tipo: dados.centros.length ? "UNIDADE" : "EMPRESA" })} className={botao}>
          Novo centro
        </button>
      </Cabecalho>
      {formNovo(null)}
      {lista.length === 0 && !novo ? (
        <p className="mt-3 text-sm text-slate-500">Nenhum centro de custo ainda. Comece pela empresa e, dentro dela, as filiais e os setores.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {lista.map((c) => (
            <li key={c.id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" style={{ paddingLeft: `${c.nivel * 1.25}rem` }}>
                {edit?.id === c.id ? (
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      rodar(() => saveCentroCusto({ id: c.id, paiId: c.paiId, nome: edit.nome, tipo: c.tipo, documento: c.documento }, entidadeId), "Centro renomeado.", () => setEdit(null));
                    }}
                  >
                    <input autoFocus aria-label={`Novo nome de ${c.nome}`} value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} className={`${campo} w-56`} />
                    <button type="submit" disabled={pending} className={link}>
                      Salvar
                    </button>
                    <button type="button" onClick={() => setEdit(null)} className={link}>
                      Cancelar
                    </button>
                  </form>
                ) : (
                  <span className={`text-sm font-medium ${c.ativo ? "" : "text-slate-400 line-through"}`}>{c.nome}</span>
                )}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{ROTULO_TIPO_CENTRO[c.tipo]}</span>
                <span className="ml-auto flex gap-3">
                  {c.ativo && (
                    <button type="button" className={link} onClick={() => setNovo({ paiId: c.id, nome: "", tipo: tipoFilho(c.tipo) })}>
                      + dentro
                    </button>
                  )}
                  <button type="button" className={link} onClick={() => setEdit({ id: c.id, nome: c.nome })}>
                    Renomear
                  </button>
                  <button
                    type="button"
                    className={link}
                    disabled={pending}
                    onClick={() => rodar(() => setCentroAtivo(c.id, !c.ativo, entidadeId), c.ativo ? "Centro desativado." : "Centro reativado.")}
                  >
                    {c.ativo ? "Desativar" : "Reativar"}
                  </button>
                </span>
              </div>
              {formNovo(c.id)}
            </li>
          ))}
        </ul>
      )}
      {dados.centros.some((c) => !c.ativo) && (
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-500">
          <input type="checkbox" checked={mostrarInativos} onChange={(e) => setMostrarInativos(e.target.checked)} /> Mostrar inativos
        </label>
      )}
    </section>
  );
}

// ───────────── Contas bancárias ─────────────

type ContaForm = {
  id?: string;
  tipo: TipoConta;
  apelido: string;
  bancoCodigo: string;
  agencia: string;
  conta: string;
  saldo: string;
  data: string;
  // 1e: cheque especial (corrente) e cartão de crédito
  limite: string;
  taxa: string;
  fechamento: string;
  vencimento: string;
  pagadora: string;
};
const contaVazia = (): ContaForm => ({ tipo: "CORRENTE", apelido: "", bancoCodigo: "", agencia: "", conta: "", saldo: "0,00", data: hoje(), limite: "", taxa: "", fechamento: "", vencimento: "", pagadora: "" });
const diaOuNulo = (s: string) => (s.trim() ? Number(s) : null);

function ContasBancarias({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const { pending, rodar } = useAcao();
  const [f, setF] = useState<ContaForm | null>(null);
  const salvar = () => {
    if (!f) return;
    let centavos: number;
    try {
      centavos = toCentavos(f.saldo || "0");
    } catch {
      toast.error("Saldo inicial no formato 1.234,56.");
      return;
    }
    let limiteCentavos: number | null = null;
    try {
      limiteCentavos = f.tipo === "CORRENTE" && f.limite.trim() ? toCentavos(f.limite) : null;
    } catch {
      toast.error("Limite do cheque especial no formato 1.234,56.");
      return;
    }
    const taxa = f.tipo === "CORRENTE" && f.taxa.trim() ? Number(f.taxa.replace(/\s|%/g, "").replace(",", ".")) : null;
    if (taxa !== null && !Number.isFinite(taxa)) return void toast.error("Taxa do cheque especial no formato 7,9.");
    rodar(
      () =>
        saveContaBancaria(
          {
            id: f.id,
            tipo: f.tipo,
            apelido: f.apelido,
            bancoCodigo: f.bancoCodigo || null,
            agencia: f.agencia || null,
            conta: f.conta || null,
            saldoInicialCentavos: centavos,
            saldoInicialData: f.data,
            limiteCentavos,
            taxaBp: taxa === null ? null : Math.round(taxa * 100),
            fechamentoDia: f.tipo === "CARTAO_CREDITO" ? diaOuNulo(f.fechamento) : null,
            vencimentoDia: f.tipo === "CARTAO_CREDITO" ? diaOuNulo(f.vencimento) : null,
            contaPagamentoId: f.tipo === "CARTAO_CREDITO" ? f.pagadora || null : null,
          },
          entidadeId,
        ),
      f.id ? "Conta atualizada." : "Conta criada.",
      () => setF(null),
    );
  };
  return (
    <section className={card}>
      <Cabecalho titulo="Contas bancárias e caixas" texto="Cada conta, caixa físico, maquininha ou cartão vira um extrato a conciliar. O saldo inicial é o da data em que o controle começa.">
        <button type="button" onClick={() => setF(contaVazia())} className={botao}>
          Nova conta
        </button>
      </Cabecalho>
      {f && (
        <form
          className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            salvar();
          }}
        >
          <Rotulo texto="Tipo">
            <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoConta })} className={campo}>
              {TIPOS_CONTA.map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_CONTA[t]}
                </option>
              ))}
            </select>
          </Rotulo>
          <Rotulo texto="Apelido">
            <input value={f.apelido} onChange={(e) => setF({ ...f, apelido: e.target.value })} placeholder="Itaú PJ" className={campo} />
          </Rotulo>
          <Rotulo texto="Banco (código)">
            <input value={f.bancoCodigo} onChange={(e) => setF({ ...f, bancoCodigo: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="341" inputMode="numeric" className={campo} />
          </Rotulo>
          <Rotulo texto="Agência">
            <input value={f.agencia} onChange={(e) => setF({ ...f, agencia: e.target.value })} inputMode="numeric" className={campo} />
          </Rotulo>
          <Rotulo texto="Conta">
            <input value={f.conta} onChange={(e) => setF({ ...f, conta: e.target.value })} className={campo} />
          </Rotulo>
          <Rotulo texto="Saldo inicial (R$)">
            <input value={f.saldo} onChange={(e) => setF({ ...f, saldo: e.target.value })} inputMode="decimal" className={campo} />
          </Rotulo>
          <Rotulo texto="Data do saldo">
            <input type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} className={campo} />
          </Rotulo>
          {f.tipo === "CORRENTE" && (
            <>
              <Rotulo texto="Limite do cheque especial (R$)">
                <input value={f.limite} onChange={(e) => setF({ ...f, limite: e.target.value })} placeholder="opcional" inputMode="decimal" className={campo} />
              </Rotulo>
              <Rotulo texto="Taxa do cheque especial (% ao mês)">
                <input value={f.taxa} onChange={(e) => setF({ ...f, taxa: e.target.value })} placeholder="até 8" inputMode="decimal" className={campo} />
              </Rotulo>
            </>
          )}
          {f.tipo === "CARTAO_CREDITO" && (
            <>
              <Rotulo texto="Dia de fechamento">
                <input value={f.fechamento} onChange={(e) => setF({ ...f, fechamento: e.target.value.replace(/\D/g, "").slice(0, 2) })} placeholder="1 a 28" inputMode="numeric" className={campo} />
              </Rotulo>
              <Rotulo texto="Dia de vencimento">
                <input value={f.vencimento} onChange={(e) => setF({ ...f, vencimento: e.target.value.replace(/\D/g, "").slice(0, 2) })} placeholder="1 a 28" inputMode="numeric" className={campo} />
              </Rotulo>
              <Rotulo texto="Conta que paga a fatura">
                <select value={f.pagadora} onChange={(e) => setF({ ...f, pagadora: e.target.value })} className={campo}>
                  <option value="">Escolha…</option>
                  {dados.contas
                    .filter((c) => c.tipo === "CORRENTE" && c.ativo && c.id !== f.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.apelido}
                      </option>
                    ))}
                </select>
              </Rotulo>
            </>
          )}
          <div className="flex items-end gap-3">
            <button type="submit" disabled={pending} className={botao}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar
            </button>
            <button type="button" onClick={() => setF(null)} className={link}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {dados.contas.length === 0 ? (
        !f && <p className="mt-3 text-sm text-slate-500">Nenhuma conta cadastrada.</p>
      ) : (
        <Tabela cabecalho={["Conta", "Tipo", "Banco / agência / conta", "Saldo inicial", ""]}>
          {dados.contas.map((c) => (
            <tr key={c.id} className={`border-b border-slate-100 dark:border-slate-800 ${c.ativo ? "" : "text-slate-400"}`}>
              <td className="py-2 pr-3 font-medium">{c.apelido}</td>
              <td className="py-2 pr-3">
                {ROTULO_TIPO_CONTA[c.tipo as TipoConta] ?? c.tipo}
                {c.chequeEspecialLimiteCentavos != null && (
                  <span className="block text-xs text-slate-500">
                    Limite {formatBRL(c.chequeEspecialLimiteCentavos)}
                    {c.chequeEspecialTaxaBp != null && ` · ${pctTxt(c.chequeEspecialTaxaBp)}% a.m.`}
                  </span>
                )}
                {c.cartaoFechamentoDia != null && (
                  <span className="block text-xs text-slate-500">
                    Fecha dia {c.cartaoFechamentoDia} · vence dia {c.cartaoVencimentoDia} · pago pela {dados.contas.find((x) => x.id === c.cartaoContaPagamentoId)?.apelido ?? "—"}
                  </span>
                )}
              </td>
              <td className="py-2 pr-3 tabular-nums">{[c.bancoCodigo, c.agencia, c.conta].filter(Boolean).join(" / ") || "—"}</td>
              <td className="py-2 pr-3 tabular-nums">
                {formatBRL(c.saldoInicialCentavos)} <span className="text-xs text-slate-500">em {brDate(c.saldoInicialData)}</span>
              </td>
              <td className="py-2 text-right whitespace-nowrap">
                <button
                  type="button"
                  className={`${link} mr-3`}
                  onClick={() =>
                    setF({
                      id: c.id,
                      tipo: c.tipo as TipoConta,
                      apelido: c.apelido,
                      bancoCodigo: c.bancoCodigo ?? "",
                      agencia: c.agencia ?? "",
                      conta: c.conta ?? "",
                      saldo: formatBRL(c.saldoInicialCentavos).replace("R$ ", ""),
                      data: c.saldoInicialData,
                      limite: c.chequeEspecialLimiteCentavos == null ? "" : formatBRL(c.chequeEspecialLimiteCentavos).replace("R$ ", ""),
                      taxa: c.chequeEspecialTaxaBp == null ? "" : pctTxt(c.chequeEspecialTaxaBp),
                      fechamento: c.cartaoFechamentoDia == null ? "" : String(c.cartaoFechamentoDia),
                      vencimento: c.cartaoVencimentoDia == null ? "" : String(c.cartaoVencimentoDia),
                      pagadora: c.cartaoContaPagamentoId ?? "",
                    })
                  }
                >
                  Editar
                </button>
                <button type="button" className={link} disabled={pending} onClick={() => rodar(() => setContaAtiva(c.id, !c.ativo, entidadeId), c.ativo ? "Conta desativada." : "Conta reativada.")}>
                  {c.ativo ? "Desativar" : "Reativar"}
                </button>
              </td>
            </tr>
          ))}
        </Tabela>
      )}
    </section>
  );
}

// ───────────── Contrapartes ─────────────

type CpForm = {
  id?: string;
  tipo: TipoContraparte;
  nome: string;
  documento: string;
  registroAns: string;
  prazo: string;
  email: string;
  telefone: string;
  contaPadraoId: string;
  centroPadraoId: string;
  formaPadrao: string;
  temCpf?: boolean;
};
const cpVazia = (): CpForm => ({ tipo: "FORNECEDOR", nome: "", documento: "", registroAns: "", prazo: "", email: "", telefone: "", contaPadraoId: "", centroPadraoId: "", formaPadrao: "" });

function Contrapartes({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const { pending, rodar } = useAcao();
  const [f, setF] = useState<CpForm | null>(null);
  const [importando, setImportando] = useState(false);
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<string>("");
  const centrosAtivos = dados.centros.filter((c) => c.ativo);
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return dados.contrapartes.filter((c) => (!tipo || c.tipo === tipo) && (!q || c.nome.toLowerCase().includes(q) || (c.documento ?? "").includes(q.replace(/\D/g, "") || "§")));
  }, [dados.contrapartes, busca, tipo]);

  return (
    <section className={card}>
      <Cabecalho titulo="Contrapartes" texto="Quem paga ou recebe: fornecedores, convênios, clientes, órgãos públicos, sócios e funcionários. CPF fica cifrado; na tela aparecem só os 2 últimos dígitos. Conta e centro padrão já vêm preenchidos na conta a pagar.">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setImportando(true)} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold dark:border-slate-700">
            Importar planilha
          </button>
          <button type="button" onClick={() => setF(cpVazia())} className={botao}>
            Nova contraparte
          </button>
        </div>
      </Cabecalho>
      {importando && <ImportarContatos entidadeId={entidadeId} fechar={() => setImportando(false)} />}
      {f && (
        <form
          className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            rodar(
              () =>
                saveContraparte(
                  {
                    id: f.id,
                    tipo: f.tipo,
                    nome: f.nome,
                    documento: f.documento || null,
                    registroAns: f.registroAns || null,
                    prazoRecebimentoDias: f.prazo ? Number(f.prazo) : null,
                    email: f.email || null,
                    telefone: f.telefone || null,
                    contaPadraoId: f.contaPadraoId || null,
                    centroPadraoId: f.centroPadraoId || null,
                    formaPadrao: f.formaPadrao || null,
                  },
                  entidadeId,
                ),
              f.id ? "Contraparte atualizada." : "Contraparte criada.",
              () => setF(null),
            );
          }}
        >
          <Rotulo texto="Tipo">
            <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoContraparte })} className={campo}>
              {TIPOS_CONTRAPARTE.filter((t) => t !== "PACIENTE").map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO_CONTRAPARTE[t]}
                </option>
              ))}
            </select>
          </Rotulo>
          <Rotulo texto="Nome">
            <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} className={campo} />
          </Rotulo>
          <Rotulo texto={f.temCpf ? "CPF/CNPJ (em branco mantém o CPF)" : "CPF ou CNPJ"}>
            <input value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} className={campo} />
          </Rotulo>
          {f.tipo === "CONVENIO" ? (
            <Rotulo texto="Registro ANS">
              <input value={f.registroAns} onChange={(e) => setF({ ...f, registroAns: e.target.value })} className={campo} />
            </Rotulo>
          ) : (
            <span />
          )}
          {(f.tipo === "CONVENIO" || f.tipo === "ADQUIRENTE" || f.tipo === "CLIENTE") && (
            <Rotulo texto="Prazo de recebimento (dias)">
              <input value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value.replace(/\D/g, "").slice(0, 3) })} inputMode="numeric" className={campo} />
            </Rotulo>
          )}
          <Rotulo texto="E-mail">
            <input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} type="email" className={campo} />
          </Rotulo>
          <Rotulo texto="Telefone">
            <input value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} className={campo} />
          </Rotulo>
          <Rotulo texto="Conta padrão (opcional)">
            <select value={f.contaPadraoId} onChange={(e) => setF({ ...f, contaPadraoId: e.target.value })} className={campo}>
              <option value="">Nenhuma</option>
              {dados.contasLancamento.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
            </select>
          </Rotulo>
          <Rotulo texto="Forma de pagamento padrão (opcional)">
            <select value={f.formaPadrao} onChange={(e) => setF({ ...f, formaPadrao: e.target.value })} className={campo}>
              <option value="">Nenhuma</option>
              {Object.entries(FORMAS_PAGAMENTO).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </Rotulo>
          <Rotulo texto="Centro padrão (opcional)">
            <select value={f.centroPadraoId} onChange={(e) => setF({ ...f, centroPadraoId: e.target.value })} className={campo}>
              <option value="">Nenhum</option>
              {centrosAtivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.caminho}
                </option>
              ))}
            </select>
          </Rotulo>
          <div className="flex items-end gap-3">
            <button type="submit" disabled={pending || !f.nome.trim()} className={botao}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Salvar
            </button>
            <button type="button" onClick={() => setF(null)} className={link}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {dados.contrapartes.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input aria-label="Buscar contraparte" placeholder="Buscar por nome ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} className={`${campo} w-64`} />
          <select aria-label="Filtrar por tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>
            <option value="">Todos os tipos</option>
            {TIPOS_CONTRAPARTE.map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO_CONTRAPARTE[t]}
              </option>
            ))}
          </select>
        </div>
      )}
      {dados.contrapartes.length === 0 ? (
        !f && <p className="mt-3 text-sm text-slate-500">Nenhuma contraparte cadastrada.</p>
      ) : (
        <Tabela cabecalho={["Nome", "Tipo", "Documento", "Prazo", ""]}>
          {lista.slice(0, 300).map((c) => (
            <tr key={c.id} className={`border-b border-slate-100 dark:border-slate-800 ${c.ativo ? "" : "text-slate-400"}`}>
              <td className="py-2 pr-3 font-medium">
                {c.nome}
                {c.padraoQuebrado && (
                  <span title="A conta ou o centro padrão foi desativado: edite o contato." className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                    precisa ajuste
                  </span>
                )}
              </td>
              <td className="py-2 pr-3">{ROTULO_TIPO_CONTRAPARTE[c.tipo as TipoContraparte] ?? c.tipo}</td>
              <td className="py-2 pr-3 font-mono text-xs">{c.documento ?? (c.cpfFinal ? `CPF ***.***.***-${c.cpfFinal}` : "—")}</td>
              <td className="py-2 pr-3">{c.prazoRecebimentoDias != null ? `${c.prazoRecebimentoDias} dias` : "—"}</td>
              <td className="py-2 text-right whitespace-nowrap">
                <button
                  type="button"
                  className={`${link} mr-3`}
                  onClick={() =>
                    setF({
                      id: c.id,
                      tipo: c.tipo as TipoContraparte,
                      nome: c.nome,
                      documento: c.documento ?? "",
                      registroAns: c.registroAns ?? "",
                      prazo: c.prazoRecebimentoDias?.toString() ?? "",
                      email: c.email ?? "",
                      telefone: c.telefone ?? "",
                      // Padrão desativado não volta para o formulário: salvar limpa.
                      contaPadraoId: dados.contasLancamento.some((x) => x.id === c.contaPadraoId) ? c.contaPadraoId! : "",
                      centroPadraoId: centrosAtivos.some((x) => x.id === c.centroPadraoId) ? c.centroPadraoId! : "",
                      formaPadrao: c.formaPadrao ?? "",
                      temCpf: !!c.cpfFinal,
                    })
                  }
                >
                  Editar
                </button>
                <button
                  type="button"
                  className={link}
                  disabled={pending}
                  onClick={() => rodar(() => setContraparteAtiva(c.id, !c.ativo, entidadeId), c.ativo ? "Contraparte desativada." : "Contraparte reativada.")}
                >
                  {c.ativo ? "Desativar" : "Reativar"}
                </button>
              </td>
            </tr>
          ))}
        </Tabela>
      )}
      {lista.length > 300 && <p className="mt-2 text-xs text-slate-500">Mostrando 300 de {lista.length}. Use a busca.</p>}
    </section>
  );
}

// ───────────── Filiais com CNPJ próprio ─────────────

function Filiais({ dados, entidadeId }: { dados: Dados; entidadeId?: string }) {
  const { pending, rodar } = useAcao();
  const [f, setF] = useState<{ nome: string; cnpj: string } | null>(null);
  const { entidade } = dados;
  if (entidade.grupo)
    return (
      <section className={card}>
        <h3 className="text-base font-semibold">Filial</h3>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Esta empresa é filial de{" "}
          {dados.viaBpo ? (
            <Link href={`/bpo/${entidade.grupo.id}?aba=cadastros`} className="font-medium underline">
              {entidade.grupo.nome}
            </Link>
          ) : (
            entidade.grupo.nome
          )}
          , com banco e fechamento próprios.
        </p>
      </section>
    );
  if (!dados.viaBpo && entidade.filiais.length === 0) return null;
  return (
    <section className={card}>
      <Cabecalho
        titulo="Filiais com CNPJ próprio"
        texto="Use quando a filial tem banco, fechamento e acesso próprios. Se divide o mesmo banco e caixa, cadastre-a como centro de custo do tipo Filial."
      >
        {dados.viaBpo && (
          <button type="button" onClick={() => setF({ nome: "", cnpj: "" })} className={botao}>
            Nova filial
          </button>
        )}
      </Cabecalho>
      {f && entidadeId && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            rodar(() => createFilial(f, entidadeId), "Filial criada.", () => setF(null));
          }}
        >
          <Rotulo texto="Nome">
            <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} className={`${campo} w-64`} />
          </Rotulo>
          <Rotulo texto="CNPJ">
            <input value={f.cnpj} onChange={(e) => setF({ ...f, cnpj: e.target.value })} className={campo} />
          </Rotulo>
          <button type="submit" disabled={pending || !f.nome.trim()} className={botao}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Criar filial
          </button>
          <button type="button" onClick={() => setF(null)} className={link}>
            Cancelar
          </button>
        </form>
      )}
      {entidade.filiais.length === 0 ? (
        !f && <p className="mt-3 text-sm text-slate-500">Nenhuma filial com CNPJ próprio.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {entidade.filiais.map((fl) => (
            <li key={fl.id} className="flex items-center justify-between py-2 text-sm">
              <span className="font-medium">{fl.nome}</span>
              <span className="flex items-center gap-4">
                <span className="font-mono text-xs text-slate-500">{fl.documento ?? "—"}</span>
                {dados.viaBpo && (
                  <Link href={`/bpo/${fl.id}?aba=cadastros`} className={link}>
                    Abrir
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ───────────── Papéis do plano ─────────────

function Papeis({ dados }: { dados: Dados }) {
  return (
    <section className={card}>
      <Cabecalho
        titulo="Papéis das contas do plano"
        texto={`As automações (imposto do mês, retenções, tarifas) acham a conta pelo papel, não pelo código. ${dados.planoProprio ? "Plano próprio desta empresa." : "Valem as do plano padrão."} Papel sem conta deixa a automação daquele item parada.`}
      />
      <Tabela cabecalho={["Papel", "Conta do plano"]}>
        {dados.papeis.map((p) => (
          <tr key={p.papel} className="border-b border-slate-100 dark:border-slate-800">
            <td className="py-2 pr-3">{p.rotulo}</td>
            <td className="py-2">{p.conta ? `${p.conta.codigo} · ${p.conta.nome}` : <span className="text-slate-400">sem conta</span>}</td>
          </tr>
        ))}
      </Tabela>
    </section>
  );
}

// ───────────── Peças ─────────────

function Cabecalho({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h3 className="text-base font-semibold">{titulo}</h3>
        <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">{texto}</p>
      </div>
      {children}
    </div>
  );
}

function Rotulo({ texto, children }: { texto: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-slate-600 dark:text-slate-400">
      {texto}
      {children}
    </label>
  );
}

function Tabela({ cabecalho, children }: { cabecalho: string[]; children: React.ReactNode }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-700">
            {cabecalho.map((h, i) => (
              <th key={i} className="py-2 pr-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
