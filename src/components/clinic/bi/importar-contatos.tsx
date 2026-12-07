"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, Upload } from "lucide-react";
import { conferirImportacaoContatos, importarContatos } from "@/actions/fin-importar";
import { decodificar } from "@/lib/fin/planilha";

const MODELO = "﻿nome;tipo;cnpj/cpf;e-mail;telefone\r\nLimpeza Total Ltda;Fornecedor;11.222.333/0001-81;contato@exemplo.com;(73) 99999-0000\r\n";
const TOM = {
  NOVO: "text-emerald-700 dark:text-emerald-400",
  JA_EXISTE: "text-slate-500",
  REPETIDO: "text-slate-500",
  ERRO: "text-rose-700 dark:text-rose-400",
} as const;
const btn = "inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold disabled:opacity-40 dark:border-slate-700";

type Conferencia = Awaited<ReturnType<typeof conferirImportacaoContatos>>;

/** 3d-1: importar contatos por planilha CSV: escolhe o arquivo, confere linha por linha, importa. */
export function ImportarContatos({ entidadeId, fechar }: { entidadeId?: string; fechar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [texto, setTexto] = useState<string | null>(null);
  const [conf, setConf] = useState<Conferencia | null>(null);

  function escolher(file: File | undefined) {
    if (!file) return;
    if (file.size > 2_000_000) return void toast.error("Planilha grande demais (até 2 MB).");
    start(async () => {
      const t = decodificar(new Uint8Array(await file.arrayBuffer()));
      setTexto(t);
      setConf(await conferirImportacaoContatos(t, entidadeId));
    });
  }

  function importar() {
    if (!texto) return;
    start(async () => {
      const r = await importarContatos(texto, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.criados} ${r.criados === 1 ? "contato importado" : "contatos importados"}${r.pulados ? `; ${r.pulados} ${r.pulados === 1 ? "linha ficou" : "linhas ficaram"} de fora` : ""}.`);
      router.refresh();
      fechar();
    });
  }

  const conta = (s: keyof typeof TOM) => conf?.linhas.filter((l) => l.status === s).length ?? 0;
  const novos = conta("NOVO");
  const problemas = conf?.linhas.filter((l) => l.status !== "NOVO") ?? [];

  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Salve a planilha como CSV. Colunas lidas pelo nome: <b>nome</b> (obrigatória), tipo (Fornecedor se ficar vazio), CNPJ/CPF, e-mail e telefone. Quem já está cadastrado (mesmo documento, ou mesmo nome quando não há documento) fica de fora. Nada é gravado antes de você clicar em Importar.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input id="importar-contatos-arquivo" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => {
            escolher(e.target.files?.[0]);
            e.target.value = "";
          }} />
        <label htmlFor="importar-contatos-arquivo" className={`${btn} cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />} Escolher planilha
        </label>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(MODELO)}`} download="modelo-contatos.csv" className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:underline dark:text-slate-300">
          <Download className="h-4 w-4" aria-hidden /> Baixar modelo
        </a>
        <button type="button" onClick={fechar} className="ml-auto text-sm text-slate-500 hover:underline">
          Fechar
        </button>
      </div>
      {conf?.erro && <p className="text-sm text-rose-700 dark:text-rose-400">{conf.erro}</p>}
      {conf && !conf.erro && (
        <>
          <p className="text-sm" aria-live="polite">
            <b>{novos}</b> {novos === 1 ? "contato entra" : "contatos entram"}
            {conta("JA_EXISTE") > 0 && ` · ${conta("JA_EXISTE")} já cadastrado(s)`}
            {conta("REPETIDO") > 0 && ` · ${conta("REPETIDO")} repetido(s) na planilha`}
            {conta("ERRO") > 0 && ` · ${conta("ERRO")} com erro`}
          </p>
          {problemas.length > 0 && (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Linha</th>
                    <th className="py-1 pr-3 font-medium">Nome</th>
                    <th className="py-1 pr-3 font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {problemas.map((l) => (
                    <tr key={l.n} className="border-t border-slate-200 dark:border-slate-800">
                      <td className="py-1 pr-3 tabular-nums">{l.n}</td>
                      <td className="py-1 pr-3">{l.nome || "—"}</td>
                      <td className={`py-1 pr-3 ${TOM[l.status]}`}>
                        {l.status === "ERRO" ? `Erro: ${l.motivo}` : l.motivo}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button type="button" disabled={pending || novos === 0} onClick={importar} className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900">
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Importar {novos} {novos === 1 ? "contato" : "contatos"}
          </button>
        </>
      )}
    </div>
  );
}
