"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, FileText, Loader2, Upload } from "lucide-react";
import { acaoDocumento, concluirEnvioDocumento, iniciarEnvioDocumento, type CaixaData } from "@/actions/fin-documentos";
import { ROTULO_STATUS_DOC, tipoPorArquivo, type StatusDoc } from "@/lib/fin/caixa";
import { formatBRL } from "@/lib/fin/money";
import { getSupabaseClient } from "@/lib/supabase-client";
import { errorMessage } from "@/lib/error-message";
import { pedirTexto } from "@/lib/perguntar";
import { biCard as card, brDate } from "./shared";

const BUCKET = "whatsapp-media";
export type Caixa = Extract<CaixaData, { ok: true }>;
export type DocCaixa = Caixa["documentos"][number];

const link = "text-xs font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300";
const TOM: Record<StatusDoc, string> = {
  RECEBIDO: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  LIDO: "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
  PENDENTE_INFO: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  CLASSIFICADO: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  DUPLICADO: "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  DESCARTADO: "bg-slate-100 text-slate-400 dark:bg-slate-800",
};
const ABERTOS: StatusDoc[] = ["RECEBIDO", "LIDO", "PENDENTE_INFO"];

async function sha256(file: File): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function confianca(bp: number | null) {
  if (bp == null) return null;
  if (bp >= 9000) return { txt: "Lido com conferência", tom: "text-emerald-700 dark:text-emerald-400" };
  if (bp >= 6000) return { txt: "Confira os dados", tom: "text-amber-700 dark:text-amber-400" };
  return { txt: "Preencha à mão", tom: "text-rose-700 dark:text-rose-400" };
}

/** Caixa de entrada (B3): envia foto, PDF ou XML; o sistema lê e a conta sai pronta para conferir. */
export function CaixaEntrada({ caixa, entidadeId, podeLancar, lancar }: { caixa: Caixa; entidadeId?: string; podeLancar: boolean; lancar: (d: DocCaixa) => void }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const abertos = caixa.documentos.filter((d) => ABERTOS.includes(d.status));
  const lista = verTodos ? caixa.documentos : abertos;

  async function enviar(files: FileList | null) {
    if (!files?.length) return;
    const supabase = getSupabaseClient();
    if (!supabase) return void toast.error("Armazenamento indisponível.");
    let ok = 0;
    for (const file of Array.from(files).slice(0, 10)) {
      const t = tipoPorArquivo(file);
      if (!t.ok) {
        toast.error(`${file.name}: ${t.erro}`);
        continue;
      }
      setEnviando(file.name);
      try {
        const sha = await sha256(file);
        const meta = { nome: file.name, tipo: file.type, tamanho: file.size, sha256: sha };
        const ini = await iniciarEnvioDocumento(meta, entidadeId);
        if (!ini.ok) {
          toast.error(`${file.name}: ${ini.error}`);
          continue;
        }
        const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(ini.path, ini.token, file, { contentType: file.type || "application/octet-stream" });
        if (error) throw new Error("Falha no envio do arquivo.");
        const fim = await concluirEnvioDocumento({ ...meta, path: ini.path }, entidadeId);
        if (!fim.ok) toast.error(`${file.name}: ${fim.error}`);
        else if (fim.duplicado) toast.warning(`${file.name}: este boleto já está lançado ou na caixa. Ficou marcado como duplicado.`);
        else ok++;
      } catch (e) {
        toast.error(`${file.name}: ${errorMessage(e, "falha no envio.")}`);
      }
    }
    setEnviando(null);
    if (arquivo.current) arquivo.current.value = "";
    if (camera.current) camera.current.value = "";
    if (ok) toast.success(ok === 1 ? "Documento lido. Confira e lance a conta." : `${ok} documentos lidos.`);
    router.refresh();
  }

  return (
    <section className={card} aria-labelledby="caixa-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="caixa-titulo" className="text-base font-semibold">
            Caixa de entrada {abertos.length > 0 && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">{abertos.length}</span>}
          </h3>
          <p className="max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            Mande a foto ou o PDF do boleto, ou o XML da nota fiscal. A linha digitável é conferida pelos dígitos; a IA só completa o resto (quem cobra, vencimento da conta de consumo). O mesmo arquivo ou boleto não entra duas vezes.
          </p>
        </div>
        {caixa.podeEnviar && (
          <div className="flex flex-wrap gap-2">
            <input ref={arquivo} type="file" multiple accept="image/*,application/pdf,.pdf,.xml,text/xml" className="sr-only" id="caixa-arquivo" onChange={(e) => enviar(e.target.files)} />
            <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" id="caixa-camera" onChange={(e) => enviar(e.target.files)} />
            <label htmlFor="caixa-camera" className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-semibold sm:hidden dark:border-slate-700">
              <Camera className="h-4 w-4" aria-hidden /> Fotografar
            </label>
            <label
              htmlFor="caixa-arquivo"
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-100 dark:text-slate-900 ${enviando ? "pointer-events-none opacity-60" : ""}`}
            >
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
              {enviando ? `Lendo ${enviando.slice(0, 24)}…` : "Enviar documento"}
            </label>
          </div>
        )}
      </div>

      {lista.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">{caixa.documentos.length ? "Nada pendente na caixa." : "Nenhum documento enviado ainda."}</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {lista.map((d) => (
            <ItemDoc key={d.id} d={d} entidadeId={entidadeId} podeTratar={caixa.podeTratar} podeEnviar={caixa.podeEnviar} podeLancar={podeLancar} lancar={() => lancar(d)} />
          ))}
        </ul>
      )}
      {caixa.documentos.length > abertos.length && (
        <button type="button" className={`${link} mt-3`} onClick={() => setVerTodos((v) => !v)}>
          {verTodos ? "Só os pendentes" : `Ver também os tratados (${caixa.documentos.length - abertos.length})`}
        </button>
      )}
    </section>
  );
}

function ItemDoc({ d, entidadeId, podeTratar, podeEnviar, podeLancar, lancar }: { d: DocCaixa; entidadeId?: string; podeTratar: boolean; podeEnviar: boolean; podeLancar: boolean; lancar: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const e = d.extraido;
  const c = confianca(d.confiancaBp);
  const aberto = ABERTOS.includes(d.status);

  const rodar = async (evento: "pedir_info" | "responder" | "descartar" | "restaurar" | "reler") => {
    let texto: string | null | undefined;
    if (evento === "pedir_info") texto = await pedirTexto({ titulo: "Pedir informação", campo: "O que falta saber?", dica: "Ex.: este boleto é de qual unidade?", acao: "Perguntar" });
    if (evento === "responder") texto = await pedirTexto({ titulo: "Responder", texto: d.pendencia ?? undefined, campo: "Sua resposta", acao: "Responder" });
    if (evento === "descartar") texto = await pedirTexto({ titulo: `Descartar "${d.nome}"?`, campo: "Por que descartar?", dica: "Ex.: não é conta, já paga.", acao: "Descartar", perigo: true });
    if ((evento === "pedir_info" || evento === "responder" || evento === "descartar") && !texto) return;
    start(async () => {
      const r = await acaoDocumento(d.id, evento, texto ?? undefined, entidadeId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(evento === "reler" ? "Lido de novo." : "Feito.");
      router.refresh();
    });
  };

  return (
    <li className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TOM[d.status]}`}>{ROTULO_STATUS_DOC[d.status]}</span>
            {d.url ? (
              <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 truncate text-sm font-medium hover:underline">
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{d.nome}</span>
              </a>
            ) : (
              <span className="truncate text-sm font-medium">{d.nome}</span>
            )}
            <span className="text-xs text-slate-500">{brDate(d.criadoEm.slice(0, 10))}</span>
          </div>
          {e && (
            <p className="text-sm text-slate-700 dark:text-slate-300">
              {d.fornecedor ?? e.emissorNome ?? (e.emissorCnpj ? `CNPJ ${e.emissorCnpj}` : e.tipo === "NFSE" ? `NFS-e ${e.numero ?? ""}` : "Quem cobra: não lido")}
              {" · "}
              <span className="font-semibold tabular-nums">{e.valorCentavos != null ? formatBRL(e.valorCentavos) : "valor não lido"}</span>
              {" · "}
              {e.vencimento ? `vence ${brDate(e.vencimento)}` : "vencimento não lido"}
            </p>
          )}
          {c && aberto && <p className={`text-xs ${c.tom}`}>{c.txt}{e?.linhaDigitavel ? " · linha digitável conferida" : ""}</p>}
          {d.avisos.map((a, i) => (
            <p key={i} className="text-xs text-amber-700 dark:text-amber-400">
              {a}
            </p>
          ))}
          {d.pendencia && <p className="whitespace-pre-line text-xs text-slate-600 dark:text-slate-400">Pergunta: {d.pendencia}</p>}
          {d.descartadoMotivo && <p className="text-xs text-slate-500">Descartado: {d.descartadoMotivo}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
          {aberto && podeLancar && (
            <button type="button" className="inline-flex h-8 items-center rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-40" onClick={lancar} disabled={pending}>
              Lançar conta
            </button>
          )}
          {d.status === "PENDENTE_INFO" && podeEnviar && (
            <button type="button" className={link} onClick={() => rodar("responder")} disabled={pending}>
              Responder
            </button>
          )}
          {podeTratar && (d.status === "LIDO" || d.status === "RECEBIDO") && (
            <>
              <button type="button" className={link} onClick={() => rodar("pedir_info")} disabled={pending}>
                Pedir informação
              </button>
              <button type="button" className={link} onClick={() => rodar("reler")} disabled={pending}>
                Ler de novo
              </button>
            </>
          )}
          {podeTratar && aberto && (
            <button type="button" className={`${link} text-rose-700 dark:text-rose-400`} onClick={() => rodar("descartar")} disabled={pending}>
              Descartar
            </button>
          )}
          {podeTratar && d.status === "DESCARTADO" && (
            <button type="button" className={link} onClick={() => rodar("restaurar")} disabled={pending}>
              Restaurar
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
