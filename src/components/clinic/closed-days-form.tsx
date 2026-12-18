"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { addClinicClosure, removeClinicClosure } from "@/actions/clinic-closures";
import { useActionFeedback } from "@/hooks/use-action-feedback";
import { CLOSURE_LABEL_MAX } from "@/lib/clinic-closures";

type Closure = { id: string; date: string; label: string | null };

const brDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

/** Dias em que a clínica não abre, além dos feriados nacionais (que já contam sozinhos). */
export function ClosedDaysForm({ closures }: { closures: Closure[] }) {
  const { isPending, run } = useActionFeedback();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    run(() => addClinicClosure(formData), {
      successMessage: "Dia fechado cadastrado.",
      errorMessage: "Não foi possível cadastrar. Confira a data (de hoje até 2 anos à frente).",
      onSuccess: () => form.reset(),
    });
  }

  return (
    <Card className="rounded-2xl bg-white dark:bg-slate-900 shadow-xs">
      <CardContent className="space-y-4 p-6">
        <div>
          <h3 className="text-sm font-semibold">Dias fechados</h3>
          <p className="text-sm text-muted-foreground">
            Feriado da cidade, ponto facultativo ou recesso. Os feriados nacionais já contam sozinhos. Nesses dias o lembrete
            pula para o próximo dia aberto, a resposta fora do horário não promete atendimento e a Agenda mostra o dia fechado.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">
            Data
            <Input type="date" name="date" required className="h-9 w-44" />
          </label>
          <label className="grid gap-1 text-sm">
            Motivo (opcional)
            <Input name="label" maxLength={CLOSURE_LABEL_MAX} placeholder="Ex.: Aniversário da cidade" className="h-9 w-64" />
          </label>
          <Button type="submit" disabled={isPending}>Adicionar</Button>
        </form>
        {closures.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum dia fechado à frente.</p>
        ) : (
          <ul className="divide-y">
            {closures.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <span className="font-medium capitalize">{brDate(c.date)}</span>
                  {c.label ? <span className="text-muted-foreground"> · {c.label}</span> : null}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending}
                  aria-label={`Remover ${brDate(c.date)}`}
                  onClick={() => run(() => removeClinicClosure(c.id), { successMessage: "Dia removido." })}
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
