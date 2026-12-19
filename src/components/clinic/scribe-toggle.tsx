"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setScribeEnabled } from "@/actions/scribe";
import { errorMessage } from "@/lib/error-message";

/** Gestão liga/desliga o "Rascunho da consulta" na tela Meus pacientes do médico. */
export function ScribeToggle({ enabled: initial, canToggle, aiConfigured }: { enabled: boolean; canToggle: boolean; aiConfigured: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <section className="flex flex-wrap items-start justify-between gap-3 glass-surface p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">Rascunho da consulta (médicos)</h2>
        <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
          Com a autorização do paciente, o médico grava a consulta e a IA organiza um rascunho (queixa, história, conduta…)
          para ele revisar e colar no prontuário. O áudio não é guardado, e o texto some quando o médico sai da tela; fica
          registrado só quem usou e quando. A voz vai para a transcrição da OpenAI.
          {!aiConfigured && " A IA não está configurada neste ambiente."}
          {!canToggle && " Só a gestão pode mudar."}
        </p>
      </div>
      <label className="inline-flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-5 w-5 accent-emerald-600"
          checked={enabled}
          disabled={!canToggle || pending}
          onChange={(e) => {
            const next = e.target.checked;
            start(async () => {
              try {
                const s = await setScribeEnabled(next);
                setEnabled(s.enabled);
                toast.success(s.enabled ? "Rascunho da consulta ligado para os médicos." : "Rascunho da consulta desligado.");
              } catch (err) {
                toast.error(errorMessage(err, "Não deu certo."));
              }
            });
          }}
        />
        {enabled ? "Ligado" : "Desligado"}
      </label>
    </section>
  );
}
