import { z } from "zod";
import { isValidCpf } from "@/lib/cpf";

export const createAppointmentSchema = z.object({
  patientName: z
    .string()
    .trim()
    .min(3, "Informe o nome completo")
    .max(120, "Nome muito longo")
    .refine((value) => value.split(/\s+/).filter(Boolean).length >= 2, "Informe nome e sobrenome"),
  // Opcional a pedido da Santa Clara: nem sempre o atendente consegue o CPF do
  // paciente pelo WhatsApp, e travar o agendamento por isso trazia mais problema
  // que benefício. Quando informado, ainda precisa ser um CPF válido de verdade.
  patientCpf: z
    .string()
    .optional()
    .transform((value) => {
      const digits = value ? value.replace(/\D/g, "") : "";
      return digits || undefined;
    })
    .refine((value) => value === undefined || isValidCpf(value), "CPF inválido — confira os números"),
  patientPhone: z
    .string()
    .transform((value) => {
      // O telefone do Contact é sempre salvo com DDI 55 (ex: 5577999990000) —
      // remove antes de validar, senão nenhum contato real passa na checagem.
      const digits = value.replace(/\D/g, "");
      return digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
    })
    .refine((value) => value.length >= 10 && value.length <= 11, "WhatsApp inválido"),
  clinicProcedureId: z.string().min(1).max(200),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha uma data"),
  timeSlot: z.string().max(20).optional(),
  /** Atendimento por ordem de chegada: `timeSlot` é só o "a partir de" daquele paciente. */
  arrivalOrder: z.boolean().optional(),
  notes: z.string().max(1000, "Observação muito longa (até 1000 caracteres)").optional(),
  /** Só usado no fluxo de integração hospitalar (Santa Clara/bridge) — clínicas do
   * marketplace não têm conceito de médico específico no agendamento rápido. */
  medicoId: z.string().optional(),
  /** Idem — convênio do paciente nesse agendamento hospitalar. Sem escolha, o
   * bridge usa o Particular por padrão. */
  convenioId: z.string().optional(),
  /** Idem — paciente já cadastrado no sistema hospitalar, escolhido via busca por
   * nome, pra reaproveitar o cadastro em vez de criar um novo. */
  patientId: z.string().optional(),
  /** "Enviar confirmação ao paciente" do painel (ponte). */
  sendToPatient: z.boolean().optional(),
});

export type CreateAppointmentInput = z.input<typeof createAppointmentSchema>;
