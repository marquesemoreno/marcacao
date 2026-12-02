-- Consumo de IA por clínica (Prioridade 3, item 15). Só contagens, nenhum conteúdo.
CREATE TABLE "ai_usos" (
  "id" TEXT NOT NULL,
  "clinic_id" TEXT NOT NULL,
  "dia" DATE NOT NULL,
  "feature" TEXT NOT NULL,
  "modelo" TEXT NOT NULL,
  "chamadas" INTEGER NOT NULL DEFAULT 0,
  "tokens_entrada" BIGINT NOT NULL DEFAULT 0,
  "tokens_saida" BIGINT NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_usos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ai_usos_clinic_id_dia_feature_modelo_key" ON "ai_usos"("clinic_id", "dia", "feature", "modelo");
CREATE INDEX "ai_usos_dia_idx" ON "ai_usos"("dia");
ALTER TABLE "ai_usos" ENABLE ROW LEVEL SECURITY;

-- Limite mensal (franquia) por clínica: só aviso.
CREATE TABLE "ai_limites" (
  "clinic_id" TEXT NOT NULL,
  "limite_tokens_mes" BIGINT NOT NULL,
  "atualizado_por" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_limites_pkey" PRIMARY KEY ("clinic_id"),
  CONSTRAINT "ai_limites_positivo_check" CHECK ("limite_tokens_mes" > 0)
);
ALTER TABLE "ai_limites" ENABLE ROW LEVEL SECURITY;
