"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Paperclip } from "lucide-react";
import { concluirComprovante, iniciarComprovante } from "@/actions/fin-regras";
import { getSupabaseClient } from "@/lib/supabase-client";

const BUCKET = "whatsapp-media";

async function sha256(file: File): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comprovante do pagamento (B4b): abre o anexado ou sobe foto/PDF direto ao Storage privado. */
export function ComprovanteBaixa({ movimentoId, comprovante, podeAnexar, entidadeId }: { movimentoId: string; comprovante: { nome: string; url: string | null } | null; podeAnexar: boolean; entidadeId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  if (comprovante)
    return comprovante.url ? (
      <a href={comprovante.url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center gap-0.5 font-medium text-emerald-700 hover:underline dark:text-emerald-400" title={comprovante.nome}>
        <Paperclip className="h-3 w-3" aria-hidden /> comprovante
      </a>
    ) : (
      <span className="ml-1">· comprovante anexado</span>
    );
  if (!podeAnexar) return null;

  const enviar = (file: File) =>
    start(async () => {
      if (!/^(image\/|application\/pdf)/.test(file.type)) return void toast.error("Comprovante é foto ou PDF.");
      const supabase = getSupabaseClient();
      if (!supabase) return void toast.error("Armazenamento indisponível.");
      const meta = { nome: file.name, tipo: file.type, tamanho: file.size, sha256: await sha256(file) };
      const ini = await iniciarComprovante(movimentoId, meta, entidadeId);
      if (!ini.ok) return void toast.error(ini.error);
      if (!ini.vinculado) {
        const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(ini.path, ini.token, file, { contentType: file.type });
        if (error) return void toast.error("O envio falhou. Tente de novo.");
        const fim = await concluirComprovante(movimentoId, { ...meta, path: ini.path }, entidadeId);
        if (!fim.ok) return void toast.error(fim.error);
      }
      toast.success("Comprovante anexado.");
      router.refresh();
    });

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        aria-label="Anexar comprovante do pagamento"
        data-movimento={movimentoId}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) enviar(f);
        }}
      />
      <button type="button" className="ml-1 inline-flex items-center gap-0.5 font-medium text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300" disabled={pending} onClick={() => input.current?.click()}>
        {pending ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Paperclip className="h-3 w-3" aria-hidden />} anexar comprovante
      </button>
    </>
  );
}
