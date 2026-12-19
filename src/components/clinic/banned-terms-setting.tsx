"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setBannedTerms } from "@/actions/banned-terms";
import { errorMessage } from "@/lib/error-message";

/** Gestão lista as palavras que a IA não pode usar (src/lib/banned-terms.ts). */
export function BannedTermsSetting({ terms, canEdit }: { terms: string[]; canEdit: boolean }) {
  const [text, setText] = useState(terms.join("\n"));
  const [saved, setSaved] = useState(terms.join("\n"));
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      try {
        const s = await setBannedTerms(text);
        const next = s.terms.join("\n");
        setText(next);
        setSaved(next);
        toast.success(s.terms.length ? `${s.terms.length} termo(s) salvo(s).` : "Lista vazia: nenhum termo barrado.");
      } catch (err) {
        toast.error(errorMessage(err, "Não deu certo."));
      }
    });

  return (
    <section className="glass-surface p-5">
      <h2 className="text-sm font-semibold">Palavras que a IA não usa</h2>
      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
        Uma por linha (ex.: barato, promoção, nome de concorrente). A resposta da IA ao paciente é reescrita sem a
        palavra; se não der, a conversa passa para a equipe. Sugestões do Copiloto e textos do Assistente de Marketing
        com a palavra são descartados. Vale a palavra exata: para barrar “barata”, inclua também. Até 30 termos.{!canEdit && " Só a gestão pode mudar."}
      </p>
      <textarea
        rows={4}
        value={text}
        disabled={!canEdit || pending}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
        aria-label="Palavras que a IA não usa"
        className="mt-3 w-full rounded-2xl border border-slate-200 bg-white/80 p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-70 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
      />
      {canEdit && text !== saved && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            disabled={pending}
            onClick={save}
            className="h-9 rounded-full bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            Salvar palavras
          </button>
        </div>
      )}
    </section>
  );
}
