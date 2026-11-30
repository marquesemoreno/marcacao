-- Rascunho da consulta (escriba): liga/desliga por clínica. Conteúdo nunca é gravado.
CREATE TABLE "clinic_scribe_settings" (
    "clinic_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "clinic_scribe_settings_pkey" PRIMARY KEY ("clinic_id")
);
-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "clinic_scribe_settings" ENABLE ROW LEVEL SECURITY;
