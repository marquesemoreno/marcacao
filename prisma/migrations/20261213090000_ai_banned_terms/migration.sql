-- Termos que a clínica não quer nos textos da IA (src/lib/banned-terms.ts). Só palavras da
-- clínica, sem dado de paciente. ai_attendant_configs já tem RLS ligado.
ALTER TABLE "ai_attendant_configs" ADD COLUMN "banned_terms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ai_attendant_configs" ADD CONSTRAINT "ai_attendant_configs_banned_terms_max" CHECK (cardinality("banned_terms") <= 30);
