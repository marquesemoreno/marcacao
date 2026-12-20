"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, FolderOpen, Loader2, Lock, LockOpen, Package, Trash2, Upload } from "lucide-react";
import { fecharMes, getFechamentoMes, reabrirMes } from "@/actions/fin-fechamento";
import { exportarMesContador } from "@/actions/fin-exportar-contador";
import { apagarArquivoPasta, concluirEnvioPasta, getPastaMes, iniciarEnvioPasta, linkArquivoPasta, type PastaMesData } from "@/actions/fin-pasta-mes";
import { arquivoPasta } from "@/lib/fin/pasta-mes";
import { getSupabaseClient } from "@/lib/supabase-client";
import { errorMessage } from "@/lib/error-message";
import { confirmar, pedirTexto } from "@/lib/perguntar";

const BUCKET = "whatsapp-media";
const btn = "inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";

async function sha256(file: File): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const tamanho = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
function salvar(blob: Blob, nome: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Bahia", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Pasta do mês (3c): provas do fechamento por competência. Só guarda; não trava lançamento. */
export function PastaMes({ entidadeId }: { entidadeId?: string }) {
  const [mes, setMes] = useState<string | undefined>(undefined);
  const [dados, setDados] = useState<PastaMesData | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [exportando, setExportando] = useState<"planilha" | "pacote" | null>(null);
  const [fech, setFech] = useState<Awaited<ReturnType<typeof getFechamentoMes>> | null>(null);
  const [mexendoMes, setMexendoMes] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const carregar = useCallback(() => getPastaMes(mes, entidadeId).then(setDados).catch(() => setDados({ ok: false, error: "Não deu para abrir a pasta." })), [mes, entidadeId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const competencia = dados?.ok ? dados.competencia : mes;
  const carregarFech = useCallback(() => (competencia ? getFechamentoMes(competencia, entidadeId).then(setFech).catch(() => setFech(null)) : undefined), [competencia, entidadeId]);
  useEffect(() => {
    void carregarFech();
  }, [carregarFech]);

  /** Fecha (trava) ou reabre o mês escolhido; a trava de fato é do banco. */
  async function mudarMes(fechar: boolean) {
    if (!competencia) return;
    const rot = competencia.split("-").reverse().join("/");
    let motivo = "";
    if (fechar && !(await confirmar({ titulo: `Fechar ${rot}?`, texto: `Depois disso nada com data ou competência em ${rot} entra, sai ou muda até alguém reabrir.`, acao: "Fechar o mês" }))) return;
    if (!fechar) {
      motivo = (await pedirTexto({ titulo: `Reabrir ${rot}?`, campo: "Motivo", dica: "Fica no histórico.", acao: "Reabrir o mês", perigo: true })) ?? "";
      if (!motivo) return;
    }
    setMexendoMes(true);
    const r = fechar ? await fecharMes(competencia, entidadeId) : await reabrirMes(competencia, motivo, entidadeId);
    setMexendoMes(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(fechar ? `${rot} fechado.` : `${rot} reaberto.`);
    if ("aviso" in r && r.aviso) toast.warning(r.aviso);
    void carregarFech();
  }

  async function enviar(files: FileList | null) {
    if (!files?.length || !competencia) return;
    const supabase = getSupabaseClient();
    if (!supabase) return void toast.error("Armazenamento indisponível.");
    let ok = 0;
    for (const file of Array.from(files).slice(0, 10)) {
      const t = arquivoPasta(file);
      if (!t.ok) {
        toast.error(`${file.name}: ${t.erro}`);
        continue;
      }
      setEnviando(file.name);
      try {
        const meta = { nome: file.name, tipo: file.type, tamanho: file.size, sha256: await sha256(file), mes: competencia };
        const ini = await iniciarEnvioPasta(meta, entidadeId);
        if (!ini.ok) {
          toast.error(`${file.name}: ${ini.error}`);
          continue;
        }
        const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(ini.path, ini.token, file, { contentType: file.type || "application/octet-stream" });
        if (error) throw new Error("Falha no envio do arquivo.");
        const fim = await concluirEnvioPasta({ ...meta, path: ini.path }, entidadeId);
        if (!fim.ok) toast.error(`${file.name}: ${fim.error}`);
        else ok++;
      } catch (e) {
        toast.error(`${file.name}: ${errorMessage(e, "falha no envio.")}`);
      }
    }
    setEnviando(null);
    if (input.current) input.current.value = "";
    if (ok) toast.success(ok === 1 ? "Arquivo guardado na pasta." : `${ok} arquivos guardados na pasta.`);
    void carregar();
  }

  async function baixar(id: string) {
    const r = await linkArquivoPasta(id, entidadeId);
    if (!r.ok) return void toast.error(r.error);
    window.location.href = r.url;
  }

  /** 3e: planilha de caixa (CSV) ou o pacote .zip montado aqui (planilhas + arquivos da pasta). */
  async function exportar(pacote: boolean) {
    if (!competencia) return;
    setExportando(pacote ? "pacote" : "planilha");
    try {
      const r = await exportarMesContador(competencia, pacote, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      if (r.caixa.split("\r\n").length <= 2) toast.info("Nenhum movimento de banco neste mês: a planilha de caixa saiu só com o cabeçalho.");
      if (!pacote) return salvar(new Blob([r.caixa], { type: "text/csv;charset=utf-8" }), `caixa-${competencia}.csv`);
      const { zipSync, strToU8 } = await import("fflate");
      const arquivos: Record<string, Uint8Array> = { [`caixa-${competencia}.csv`]: strToU8(r.caixa), [`competencia-${competencia}.csv`]: strToU8(r.competencia) };
      const faltando = [...r.faltando];
      for (const a of r.arquivos) {
        const res = await fetch(a.url).catch(() => null);
        if (res?.ok) arquivos[`pasta/${a.nome}`] = new Uint8Array(await res.arrayBuffer());
        else faltando.push(a.nome);
      }
      salvar(new Blob([zipSync(arquivos, { level: 1 })], { type: "application/zip" }), `contador-${competencia}.zip`);
      if (faltando.length) toast.warning(`O pacote saiu sem: ${faltando.join(", ")}. Baixe de novo ou pegue na pasta.`);
    } catch {
      toast.error("Não deu para montar o arquivo. Tente de novo.");
    } finally {
      setExportando(null);
    }
  }

  async function apagar(id: string, nome: string) {
    if (!(await confirmar({ titulo: `Apagar "${nome}" da pasta?`, texto: "O arquivo sai do armazenamento e não volta.", acao: "Apagar", perigo: true }))) return;
    const r = await apagarArquivoPasta(id, entidadeId);
    if (!r.ok) return void toast.error(r.error);
    toast.success("Arquivo apagado.");
    void carregar();
  }

  return (
    <section className="glass-surface space-y-3 p-5" aria-labelledby="pasta-mes-titulo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 id="pasta-mes-titulo" className="flex items-center gap-2 text-base font-semibold">
            <FolderOpen className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden /> Pasta do mês
          </h2>
          <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">Guarde aqui as provas do fechamento: extratos, guias, folha, relatórios do convênio. PDF, imagem, OFX, XML, CSV ou planilha, até 15 MB.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm">
            <span className="sr-only">Mês</span>
            <input type="month" value={competencia ?? ""} onChange={(e) => e.target.value && setMes(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-transparent px-2 text-sm dark:border-slate-700" />
          </label>
          {dados?.ok && dados.podeMexer && (
            <>
              <input ref={input} id="pasta-mes-arquivo" type="file" multiple accept="image/*,application/pdf,.pdf,.ofx,.xml,.csv,.xls,.xlsx,.ods" className="sr-only" onChange={(e) => enviar(e.target.files)} />
              <label
                htmlFor="pasta-mes-arquivo"
                className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900 ${enviando ? "pointer-events-none opacity-60" : ""}`}
              >
                {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                {enviando ? `Enviando ${enviando.slice(0, 24)}…` : "Enviar arquivo"}
              </label>
            </>
          )}
        </div>
      </div>
      {fech?.ok && (
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          {fech.fechado ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
              <Lock className="h-3.5 w-3.5" aria-hidden /> Mês fechado{fech.por ? ` por ${fech.por}` : ""}
              {fech.em ? ` em ${new Date(fech.em).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" })}` : ""}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
              <LockOpen className="h-3.5 w-3.5" aria-hidden /> Mês aberto
            </span>
          )}
          {fech.podeFechar && (
            <button type="button" onClick={() => mudarMes(!fech.fechado)} disabled={mexendoMes} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">
              {mexendoMes && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {fech.fechado ? "Reabrir mês" : "Fechar mês"}
            </button>
          )}
        </div>
      )}
      {dados?.ok && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">Para o contador:</span>
          <button type="button" onClick={() => exportar(false)} disabled={!!exportando} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">
            {exportando === "planilha" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />} Baixar planilha do mês
          </button>
          <button type="button" onClick={() => exportar(true)} disabled={!!exportando} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">
            {exportando === "pacote" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Package className="h-3.5 w-3.5" aria-hidden />} Baixar pacote do mês
          </button>
        </div>
      )}
      {!dados ? (
        <p className="text-sm text-slate-500">Abrindo a pasta…</p>
      ) : !dados.ok ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">{dados.error}</p>
      ) : dados.arquivos.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum arquivo neste mês.</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {dados.arquivos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{a.nome}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tamanho(a.tamanho)} · {a.por ? `${a.por}, ` : ""}
                  {quando(a.criadoEm)}
                </p>
              </div>
              <div className="flex gap-3">
                <button type="button" className={btn} onClick={() => baixar(a.id)} aria-label={`Baixar ${a.nome}`}>
                  <Download className="h-3.5 w-3.5" aria-hidden /> Baixar
                </button>
                {dados.podeMexer && (
                  <button type="button" className={`${btn} text-rose-700 dark:text-rose-400`} onClick={() => apagar(a.id, a.nome)} aria-label={`Apagar ${a.nome}`}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden /> Apagar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
