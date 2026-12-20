"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, Upload } from "lucide-react";
import { conferirImportacaoContas, importarContas } from "@/actions/fin-importar-contas";
import { conferirImportacaoNibo, importarNibo } from "@/actions/fin-importar-nibo";
import { ehNibo } from "@/lib/fin/importar-nibo";
import { decodificar, lerCsv } from "@/lib/fin/planilha";
import { CategoriasNibo } from "./categorias-nibo";

const CAB = "descrição;contato;vencimento;valor;conta;documento;emissão;competência";
const MODELO = {
  PAGAR: `﻿${CAB}\r\nEnergia dezembro;Coelba;10/01/2027;1.234,56;4.2.04;NF 123;15/12/2026;12/2026\r\n`,
  RECEBER: `﻿${CAB}\r\nAluguel de sala janeiro;Dra. Ana Souza;05/01/2027;800,00;1.5;;;\r\n`,
};
const TOM = { NOVO: "", JA_EXISTE: "text-slate-500", REPETIDO: "text-slate-500", ERRO: "text-rose-700 dark:text-rose-400" } as const;
const btn = "inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold disabled:opacity-40 dark:border-slate-700";
const LOTE = 20;

type Conferencia = Awaited<ReturnType<typeof conferirImportacaoContas>>;
type ConferenciaNibo = Awaited<ReturnType<typeof conferirImportacaoNibo>>;

/** 3d-2: importar contas em aberto por planilha: escolhe o arquivo, confere, grava em lotes. */
export function ImportarContas({ natureza, entidadeId, fechar }: { natureza: "PAGAR" | "RECEBER"; entidadeId?: string; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [texto, setTexto] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [nibo, setNibo] = useState<ConferenciaNibo | null>(null);
  const [progresso, setProgresso] = useState<string | null>(null);

  function escolher(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) return void toast.error("Planilha grande demais (até 2 MB).");
    start(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let t: string;
      try {
        const { ehXlsx, xlsxParaCsv } = await import("@/lib/fin/xlsx");
        t = ehXlsx(bytes) ? xlsxParaCsv(bytes) : decodificar(bytes);
      } catch (e) {
        setConf(null);
        setNibo(null);
        return void toast.error(e instanceof Error ? e.message : "Não deu para ler a planilha.");
      }
      await conferir(t);
    });
  }

  async function conferir(t: string) {
    const doNibo = ehNibo(lerCsv(t)) ? await conferirImportacaoNibo(t, natureza, entidadeId) : null;
    const r = doNibo ?? (await conferirImportacaoContas(t, natureza, entidadeId));
    setTexto(t);
    setNibo(doNibo);
    setConf({ erro: r.erro, linhas: r.linhas });
  }

  function importar() {
    if (!texto || !conf) return;
    const novas = conf.linhas.filter((l) => l.status === "NOVO").map((l) => l.n);
    const lote = crypto.randomUUID().slice(0, 13);
    start(async () => {
      let criadas = 0;
      let aprovadas = 0;
      const falhas: { n: number; erro: string }[] = [];
      for (let i = 0; i < novas.length; i += LOTE) {
        setProgresso(`Gravando ${Math.min(i + LOTE, novas.length)} de ${novas.length}…`);
        const r = await (nibo ? importarNibo(texto, natureza, novas.slice(i, i + LOTE), entidadeId) : importarContas(texto, natureza, lote, novas.slice(i, i + LOTE), entidadeId));
        if (!r.ok) {
          toast.error(r.error);
          break;
        }
        criadas += r.criadas;
        aprovadas += r.aprovadas;
        falhas.push(...r.falhas);
      }
      setProgresso(null);
      if (criadas) {
        const extra = natureza === "PAGAR" ? ` (${aprovadas} já aprovada${aprovadas === 1 ? "" : "s"}, ${criadas - aprovadas} na aprovação)` : "";
        toast.success(`${criadas} ${criadas === 1 ? "conta importada" : "contas importadas"}${extra}.`);
      }
      router.refresh();
      if (falhas.length) {
        setConf({ erro: null, linhas: falhas.map((f) => ({ n: f.n, status: "ERRO" as const, descricao: conf.linhas.find((l) => l.n === f.n)?.descricao ?? "", motivo: f.erro })) });
        setTexto(null);
        setNibo(null);
      } else fechar();
    });
  }

  const conta = (s: keyof typeof TOM) => conf?.linhas.filter((l) => l.status === s).length ?? 0;
  const novas = conta("NOVO");
  const problemas = conf?.linhas.filter((l) => l.status !== "NOVO") ?? [];

  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
      <p className="text-xs text-slate-600 dark:text-slate-400">
        <b>Do Nibo:</b> envie o Excel de contas em aberto como foi baixado (até 1.000 contas). Contatos e centros de custo que faltam são criados. <b>Outra planilha:</b> uma conta por linha (até 200), em CSV. Obrigatórias: <b>vencimento</b> (dd/mm/aaaa) e <b>valor</b> (1.234,56). A <b>conta</b> é o código do plano (ex.: 4.2.04);
        sem ela vale a conta padrão do contato. O <b>contato</b> (nome ou CNPJ/CPF) precisa estar cadastrado. Emissão e competência, se vazias, seguem o vencimento.
        {natureza === "PAGAR" ? " Cada conta passa pela alçada, como a digitada: aprova sozinha ou vai para a gestão aprovar." : " A conta entra como a receber."} Nada é gravado antes de você clicar em Importar.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={`importar-contas-${natureza}`}
          type="file"
          accept=".csv,text/csv,.xls,.xlsx"
          className="sr-only"
          onChange={(e) => {
            escolher(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <label htmlFor={`importar-contas-${natureza}`} className={`${btn} cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />} Escolher planilha
        </label>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(MODELO[natureza])}`} download={`modelo-contas-${natureza === "PAGAR" ? "a-pagar" : "a-receber"}.csv`} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:underline dark:text-slate-300">
          <Download className="h-4 w-4" aria-hidden /> Baixar modelo
        </a>
        <button type="button" onClick={fechar} disabled={pending} className="ml-auto text-sm text-slate-500 hover:underline">
          Fechar
        </button>
      </div>
      {progresso && (
        <p className="text-sm" aria-live="polite">
          {progresso}
        </p>
      )}
      {conf?.erro && <p className="text-sm text-rose-700 dark:text-rose-400">{conf.erro}</p>}
      {conf && !conf.erro && (
        <>
          <p className="text-sm" aria-live="polite">
            {texto ? (
              <>
                <b>{novas}</b> {novas === 1 ? "conta entra" : "contas entram"}
                {conta("JA_EXISTE") > 0 && ` · ${conta("JA_EXISTE")} já lançada(s)`}
                {conta("REPETIDO") > 0 && ` · ${conta("REPETIDO")} repetida(s) na planilha`}
                {conta("ERRO") > 0 && ` · ${conta("ERRO")} com erro`}
              </>
            ) : (
              "Estas linhas não entraram:"
            )}
          </p>
          {nibo && (nibo.contatosNovos > 0 || nibo.centrosNovos > 0) && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Serão criados: {nibo.contatosNovos} contato(s) e {nibo.centrosNovos} centro(s) de custo.
            </p>
          )}
          {nibo && texto && <CategoriasNibo natureza={natureza} entidadeId={entidadeId} conf={nibo} bloqueado={pending} aoSalvar={() => start(() => conferir(texto))} />}
          {problemas.length > 0 && (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Linha</th>
                    <th className="py-1 pr-3 font-medium">Descrição</th>
                    <th className="py-1 pr-3 font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {problemas.map((l) => (
                    <tr key={l.n} className="border-t border-slate-200 dark:border-slate-800">
                      <td className="py-1 pr-3 tabular-nums">{l.n}</td>
                      <td className="py-1 pr-3">{l.descricao || "—"}</td>
                      <td className={`py-1 pr-3 ${TOM[l.status]}`}>{l.status === "ERRO" ? `Erro: ${l.motivo}` : l.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {texto && (
            <button type="button" disabled={pending || novas === 0} onClick={importar} className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Importar {novas} {novas === 1 ? "conta" : "contas"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
