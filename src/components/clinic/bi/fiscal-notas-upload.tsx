"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { importarNotasXml } from "@/actions/fin-fiscal";

/** Lotes pequenos: cada chamada confere e grava as notas em transação. */
const LOTE = 50;

/** Envia os XMLs das NFS-e emitidas (vários de uma vez). Só lê o arquivo no navegador e manda o
 * texto; o servidor confere e guarda a nota sem os dados do paciente. */
export function FiscalNotasUpload({ entidadeId }: { entidadeId?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();

  const enviar = (files: FileList | null) => {
    const lista = [...(files ?? [])].filter((f) => /\.xml$/i.test(f.name));
    if (input.current) input.current.value = "";
    if (!lista.length) {
      toast.error("Escolha arquivos .xml de NFS-e.");
      return;
    }
    start(async () => {
      let lidas = 0;
      let novas = 0;
      let comAchado = 0;
      const erros: string[] = [];
      for (let i = 0; i < lista.length; i += LOTE) {
        const arquivos = await Promise.all(lista.slice(i, i + LOTE).map(async (f) => ({ nome: f.name, xml: await f.text() })));
        const res = await importarNotasXml(arquivos, entidadeId);
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        lidas += res.lidas;
        novas += res.novas;
        comAchado += res.comAchado;
        erros.push(...res.erros);
      }
      if (lidas) toast.success(`${lidas} nota(s) lida(s), ${novas} nova(s). ${comAchado ? `${comAchado} com achado.` : "Nenhum achado."}`);
      if (erros.length) toast.warning(erros.slice(0, 3).join(" ") + (erros.length > 3 ? ` (+${erros.length - 3})` : ""), { duration: 10_000 });
      router.refresh();
    });
  };

  return (
    <>
      <input ref={input} type="file" accept=".xml,text/xml,application/xml" multiple className="hidden" onChange={(e) => enviar(e.target.files)} aria-label="Arquivos XML das notas" />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={pending}
        className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
        {pending ? "Conferindo…" : "Enviar XML das notas"}
      </button>
    </>
  );
}
