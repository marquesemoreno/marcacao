-- Palavra-chave por clínica. Antes a regra valia para todas as clínicas. A tabela estava
-- vazia em 18/12/2026; se tiver linha, o NOT NULL falha e nada é apagado.
DROP INDEX IF EXISTS "chat_automations_keyword_key";
ALTER TABLE "chat_automations" ADD COLUMN "clinic_id" TEXT NOT NULL;
CREATE UNIQUE INDEX "chat_automations_clinic_id_keyword_key" ON "chat_automations"("clinic_id", "keyword");
ALTER TABLE "chat_automations" ADD CONSTRAINT "chat_automations_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chat_automations" ENABLE ROW LEVEL SECURITY;
