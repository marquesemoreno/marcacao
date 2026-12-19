-- Código de 6 números que a TV mostra até a clínica aprovar (/tv/parear). Tabela nova; não mexe
-- em dado existente. Linha vive 10 min e é apagada no pedido seguinte.
CREATE TABLE "tv_pairings" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "clinic_id" TEXT,
    "display_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tv_pairings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tv_pairings_code_key" ON "tv_pairings"("code");
CREATE UNIQUE INDEX "tv_pairings_secret_hash_key" ON "tv_pairings"("secret_hash");
CREATE INDEX "tv_pairings_expires_at_idx" ON "tv_pairings"("expires_at");

ALTER TABLE "tv_pairings" ENABLE ROW LEVEL SECURITY;
