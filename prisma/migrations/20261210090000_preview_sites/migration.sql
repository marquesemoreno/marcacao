-- Sites de prévia da prospecção (Admin › Sites). Tabela nova, nada existente muda.
CREATE TABLE "preview_sites" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "dados" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "preview_sites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "preview_sites_slug_key" ON "preview_sites"("slug");

ALTER TABLE "preview_sites" ENABLE ROW LEVEL SECURITY;
