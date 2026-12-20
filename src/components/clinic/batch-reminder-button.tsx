"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { sendBatchReminders } from "@/actions/reminders";
import { toast } from "sonner";

export function BatchReminderButton() {
  const [isPending, setIsPending] = useState(false);

  async function handleBatchReminders() {
    setIsPending(true);
    try {
      const res = await sendBatchReminders();
      if (res.success) {
        toast.success(`Disparo concluído: ${res.count} lembrete(s) enviado(s) via WhatsApp!`);
      } else {
        toast.error("Não foi possível enviar os lembretes.");
      }
    } catch {
      toast.error("Erro ao processar disparo em lote.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={handleBatchReminders}
      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
      title="Disparar lembretes WhatsApp para todas as consultas pendentes"
    >
      <Send className="w-4 h-4" aria-hidden />
      <span>{isPending ? "Enviando lembretes..." : "Enviar lembretes em lote"}</span>
    </button>
  );
}
