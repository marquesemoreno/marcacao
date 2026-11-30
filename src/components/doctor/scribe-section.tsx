"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, FileText, Loader2, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { scribeGenerateDraft, scribeTranscribeChunk } from "@/actions/scribe";
import { SCRIBE_CHUNK_SECONDS, SCRIBE_MAX_CHUNKS, SCRIBE_SECTIONS, formatScribeDraft, type ScribeDraft } from "@/lib/consult-scribe";
import type { AgendaItem } from "@/lib/agenda";

type Phase = "idle" | "recording" | "paused" | "finishing" | "review" | "drafting" | "draft";

const btn =
  "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:opacity-60";

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
}

function mmss(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** Rascunho da consulta no painel do médico. Grava em trechos de 3 min; cada trecho é
 * transcrito no servidor e o áudio é descartado. Transcrição e rascunho só existem nesta
 * tela — ao sair dela, somem. */
export function ScribeSection({ item }: { item: AgendaItem }) {
  const ref = { source: item.source, externalId: item.externalId };
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [draft, setDraft] = useState<ScribeDraft | null>(null);

  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const rotateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextIndex = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const keepRecording = useRef(false);
  /** Texto de cada trecho, na ordem gravada (chegam fora de ordem se um demorar). */
  const parts = useRef<string[]>([]);
  /** Resolve quando o trecho atual termina de parar (onstop é assíncrono). */
  const segmentStopped = useRef<Promise<void>>(Promise.resolve());
  /** Muda ao descartar: resposta de trecho antigo que chegar depois é ignorada. */
  const session = useRef(0);

  const hasContent = phase !== "idle" || !!transcript || !!draft;

  useEffect(() => {
    if (!hasContent) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasContent]);

  useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(
    () => () => {
      keepRecording.current = false;
      if (rotateTimer.current) clearTimeout(rotateTimer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  function upload(blob: Blob, mine: number) {
    if (mine !== session.current) return;
    const index = nextIndex.current++;
    if (index >= SCRIBE_MAX_CHUNKS) {
      toast.error("A gravação chegou ao limite de 1 hora.");
      return;
    }
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      if (mine !== session.current) return;
      const form = new FormData();
      form.set("source", ref.source);
      form.set("externalId", ref.externalId);
      form.set("index", String(index));
      form.set("consent", "1");
      form.set("audio", blob, `trecho-${index}`);
      try {
        const r = await scribeTranscribeChunk(form);
        if (mine !== session.current) return;
        if (r.ok) parts.current[index] = r.text;
        else toast.error(`Trecho ${index + 1}: ${r.error}`);
      } catch {
        if (mine === session.current) toast.error(`Trecho ${index + 1} não foi enviado (sem conexão?).`);
      } finally {
        if (mine === session.current) setPending((n) => n - 1);
      }
    });
  }

  function startSegment(mimeType: string | undefined) {
    if (!stream.current) return;
    const rec = new MediaRecorder(stream.current, { mimeType, audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    const mine = session.current;
    let stopped = () => {};
    segmentStopped.current = new Promise<void>((r) => (stopped = r));
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      if (chunks.length) upload(new Blob(chunks, { type: rec.mimeType }), mine);
      stopped();
      if (keepRecording.current) startSegment(mimeType);
    };
    rec.start();
    recorder.current = rec;
    rotateTimer.current = setTimeout(() => rec.state === "recording" && rec.stop(), SCRIBE_CHUNK_SECONDS * 1000);
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Este navegador não grava áudio. Use o Chrome, Edge ou Safari atualizado.");
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      toast.error("Sem acesso ao microfone. Libere o microfone para este site no navegador.");
      return;
    }
    keepRecording.current = true;
    setPhase("recording");
    startSegment(pickMimeType());
  }

  function stopSegment() {
    if (rotateTimer.current) clearTimeout(rotateTimer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  function pause() {
    keepRecording.current = false;
    stopSegment();
    setPhase("paused");
  }

  function resume() {
    keepRecording.current = true;
    setPhase("recording");
    startSegment(pickMimeType());
  }

  async function finish() {
    keepRecording.current = false;
    stopSegment();
    setPhase("finishing");
    // onstop é assíncrono: espera o último trecho entrar na fila antes de aguardar a fila.
    await segmentStopped.current;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    await queue.current;
    setTranscript(parts.current.filter(Boolean).join(" ").trim());
    setPhase("review");
  }

  async function generate() {
    setPhase("drafting");
    try {
      const r = await scribeGenerateDraft(ref, transcript);
      if (!r.ok) {
        toast.error(r.error);
        setPhase("review");
        return;
      }
      setDraft(r.draft);
      setPhase("draft");
    } catch {
      toast.error("Sem conexão. A transcrição continua aqui — tente de novo.");
      setPhase("review");
    }
  }

  function discard() {
    session.current++;
    queue.current = Promise.resolve();
    keepRecording.current = false;
    stopSegment();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    nextIndex.current = 0;
    parts.current = [];
    setPending(0);
    setTranscript("");
    setDraft(null);
    setSeconds(0);
    setPhase("idle");
  }

  async function copy() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(formatScribeDraft(draft));
      toast.success("Rascunho copiado. Cole no prontuário e revise.");
    } catch {
      toast.error("Não deu para copiar. Selecione o texto e copie à mão.");
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn} border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200`}>
        <FileText className="h-4 w-4" aria-hidden /> Rascunho da consulta
      </button>
    );
  }

  return (
    <section aria-label="Rascunho da consulta" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-950/40">
      <h3 className="flex items-center gap-2 font-semibold">
        <FileText className="h-4 w-4" aria-hidden /> Rascunho da consulta
      </h3>

      {phase === "idle" && (
        <>
          <p className="mt-1 text-slate-600 dark:text-slate-400">
            Grave a consulta e a IA organiza um rascunho para você revisar e colar no prontuário. O áudio não é guardado; a
            transcrição e o rascunho somem quando você sai desta tela.
          </p>
          <label className="mt-2 flex items-start gap-2">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
            <span>O paciente foi avisado e autorizou a gravação desta consulta.</span>
          </label>
          <button type="button" disabled={!consent} onClick={() => void start()} className={`${btn} mt-2 bg-rose-600 text-white hover:bg-rose-700`}>
            <Mic className="h-4 w-4" aria-hidden /> Começar a gravar
          </button>
        </>
      )}

      {(phase === "recording" || phase === "paused" || phase === "finishing") && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 font-semibold tabular-nums" role="status">
            {phase === "recording" && <span className="size-2.5 animate-pulse rounded-full bg-rose-600" aria-hidden />}
            {phase === "recording" ? "Gravando" : phase === "paused" ? "Pausado" : "Terminando"} · {mmss(seconds)}
          </span>
          {pending > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> transcrevendo {pending} trecho{pending > 1 ? "s" : ""}
            </span>
          )}
          <span className="ml-auto flex gap-2">
            {phase === "recording" && (
              <button type="button" onClick={pause} className={`${btn} border border-slate-300 dark:border-slate-700`}>
                <Pause className="h-4 w-4" aria-hidden /> Pausar
              </button>
            )}
            {phase === "paused" && (
              <button type="button" onClick={resume} className={`${btn} border border-slate-300 dark:border-slate-700`}>
                <Play className="h-4 w-4" aria-hidden /> Continuar
              </button>
            )}
            <button type="button" disabled={phase === "finishing"} onClick={() => void finish()} className={`${btn} bg-slate-900 text-white dark:bg-white dark:text-slate-900`}>
              {phase === "finishing" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Square className="h-4 w-4" aria-hidden />} Encerrar
            </button>
          </span>
        </div>
      )}

      {(phase === "review" || phase === "drafting") && (
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className="text-xs text-slate-500 dark:text-slate-400">Transcrição (pode corrigir antes de gerar)</span>
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              rows={6}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={phase === "drafting" || !transcript.trim()} onClick={() => void generate()} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
              {phase === "drafting" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Gerar rascunho
            </button>
            <button type="button" onClick={discard} className={`${btn} text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`}>
              <Trash2 className="h-4 w-4" aria-hidden /> Descartar
            </button>
          </div>
        </div>
      )}

      {phase === "draft" && draft && (
        <div className="mt-2 space-y-2">
          <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            Rascunho feito por IA a partir da gravação: confira tudo antes de colar no prontuário. Campos vazios não foram falados.
          </p>
          {SCRIBE_SECTIONS.map((s) => (
            <label key={s.key} className="block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{s.label}</span>
              <textarea
                value={draft[s.key]}
                onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })}
                rows={draft[s.key] ? Math.min(6, Math.max(2, Math.ceil(draft[s.key].length / 70))) : 1}
                className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy()} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
              <Copy className="h-4 w-4" aria-hidden /> Copiar rascunho
            </button>
            <button type="button" onClick={() => setPhase("review")} className={`${btn} border border-slate-300 dark:border-slate-700`}>
              Ver transcrição
            </button>
            <button type="button" onClick={discard} className={`${btn} text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`}>
              <Trash2 className="h-4 w-4" aria-hidden /> Descartar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
