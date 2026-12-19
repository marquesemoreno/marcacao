"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createClinicalIndications } from "@/actions/clinical-indication";
import { INDICATION_KINDS, INDICATION_LABELS, parseIndicationInput, type IndicationKind } from "@/lib/clinical-indication";
import type { AgendaItem } from "@/lib/agenda";
import { toTitleCase } from "@/lib/agenda-ui";
import { errorMessage } from "@/lib/error-message";

const input =
  "h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500";

/** "Saiu com indicação?": a recepção anota, na saída, o que o médico indicou. Alimenta o
 * funil clínico (Relatórios › Caminho do dinheiro, etapa 4). */
export function IndicationDialog({ item, onClose }: { item: AgendaItem | null; onClose: () => void }) {
  const [kinds, setKinds] = useState<IndicationKind[]>([]);
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setKinds([]);
      setDescription("");
      setValue("");
    }
  }, [item]);

  const toggle = (k: IndicationKind) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  async function save() {
    if (!item) return;
    // Mesma regra do servidor, aqui: em produção o Next esconde a mensagem do erro lançado lá.
    try {
      parseIndicationInput({ kinds, description, value });
    } catch (e) {
      return void toast.error(e instanceof Error ? e.message : "Confira o que foi preenchido.");
    }
    setSaving(true);
    try {
      const { count } = await createClinicalIndications({
        source: item.source,
        externalId: item.externalId,
        date: item.date,
        patientName: item.patientName,
        phone: item.phone,
        doctor: item.doctor,
        kinds,
        description,
        value,
      });
      toast.success(count === 1 ? "Indicação anotada" : `${count} indicações anotadas`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e, "Não foi possível anotar. Tente de novo."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Saiu com indicação?</DialogTitle>
          <DialogDescription>
            {item ? toTitleCase(item.patientName || "Paciente") : ""}
            {item?.doctor ? ` · ${toTitleCase(item.doctor)}` : ""}. Quando ele voltar para fazer, a indicação fecha sozinha.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-800 dark:text-slate-100">O médico indicou</legend>
            <div className="flex flex-wrap gap-2">
              {INDICATION_KINDS.map((k) => (
                <label
                  key={k}
                  className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500/50 ${
                    kinds.includes(k)
                      ? "border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100"
                      : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  }`}
                >
                  <input type="checkbox" className="size-4 accent-emerald-600" checked={kinds.includes(k)} onChange={() => toggle(k)} />
                  {INDICATION_LABELS[k]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-800 dark:text-slate-100">O quê (opcional)</span>
            <input className={input} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: ressonância de joelho" />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-800 dark:text-slate-100">Valor estimado (opcional)</span>
            <input className={input} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ex.: 1.200,00" />
            <span className="block text-xs text-slate-500 dark:text-slate-400">Sem valor, a perda aparece só em quantidade no relatório.</span>
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
            >
              Não saiu com indicação
            </button>
            <button
              type="submit"
              disabled={saving || kinds.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:ring-offset-2"
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Anotar
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
