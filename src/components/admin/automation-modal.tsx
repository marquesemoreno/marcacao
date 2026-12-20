"use client";

import { errorMessage } from "@/lib/error-message";
import { useState } from "react";
import { Plus, Pencil, MessageSquareText } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createChatAutomation, updateChatAutomation } from "@/actions/chat-automations";
import { toast } from "sonner";

type AutomationRecord = { id: string; clinicId: string; keyword: string; responseText: string; active: boolean; clinic: { tradeName: string } };

type AutomationModalProps = {
  automation?: AutomationRecord;
  clinics: { id: string; tradeName: string }[];
  onSaved?: (automation: AutomationRecord) => void;
};

export function AutomationModal({ automation, clinics, onSaved }: AutomationModalProps) {
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isEditing = Boolean(automation);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);
    const input = {
      clinicId: String(formData.get("clinicId") ?? ""),
      keyword: String(formData.get("keyword") ?? ""),
      responseText: String(formData.get("responseText") ?? ""),
    };

    try {
      const saved = automation
        ? await updateChatAutomation(automation.id, input)
        : await createChatAutomation(input);
      toast.success(automation ? "Automação atualizada com sucesso!" : "Automação criada com sucesso!");
      onSaved?.(saved);
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error, "Erro ao salvar. Confira se essa palavra-chave já não está em uso."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        className={
          isEditing
            ? "inline-flex items-center justify-center w-8 h-8 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-all"
            : "inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
        }
        title={isEditing ? "Editar automação" : undefined}
      >
        {isEditing ? <Pencil className="w-3.5 h-3.5" /> : (
          <>
            <Plus className="w-4 h-4" />
            <span>Nova automação</span>
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg rounded-3xl p-6 sm:p-8">
        <DialogHeader className="space-y-1">
          <DialogTitle className="text-xl font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-emerald-600" />
            {isEditing ? "Editar Automação" : "Nova Automação por Palavra-Chave"}
          </DialogTitle>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Quando um paciente desta clínica mandar uma mensagem com essa palavra, a resposta abaixo sai
            pelo WhatsApp. Não responde em conversa que já tem atendente nem repete a mesma resposta em 12 h.
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-4">
          <div>
            <label htmlFor="automation-clinic" className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
              Clínica *
            </label>
            <select
              id="automation-clinic"
              name="clinicId"
              required
              defaultValue={automation?.clinicId ?? ""}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            >
              <option value="" disabled>Escolha a clínica</option>
              {clinics.map((c) => (
                <option key={c.id} value={c.id}>{c.tradeName}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
              Palavra-chave *
            </label>
            <input
              name="keyword"
              required
              defaultValue={automation?.keyword}
              placeholder="Ex: horário, endereço, preço"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
              Não diferencia maiúsculas nem acentos. Dispara quando a palavra inteira aparece na mensagem (“oi” não dispara com “boi”).
            </p>
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
              Resposta automática *
            </label>
            <textarea
              name="responseText"
              required
              rows={4}
              defaultValue={automation?.responseText}
              placeholder="Ex: Nosso horário de atendimento é de segunda a sexta, das 8h às 18h."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white shadow-xs disabled:opacity-60"
            >
              {isSubmitting ? "Salvando..." : isEditing ? "Salvar Alterações" : "Criar Automação"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
