-- Plano de contas ampliado (Fatia 1a, 03/12/2026): tipo de fluxo e palavras-chave por conta.
-- Só acrescenta colunas; nada existente muda. Depois rode scripts/fin-seed-plano-padrao.ts.
ALTER TABLE "fin_plano_contas" ADD COLUMN "tipo_fluxo" TEXT;
ALTER TABLE "fin_plano_contas" ADD COLUMN "palavras_chave" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
