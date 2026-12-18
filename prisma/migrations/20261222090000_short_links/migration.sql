-- Link curto rastreado (/r/<slug>). Tabela nova; não mexe em dado existente.
CREATE TABLE "short_links" (
    "id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "campaign" TEXT NOT NULL DEFAULT '',
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "last_click_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "short_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "short_links_slug_key" ON "short_links"("slug");
CREATE INDEX "short_links_clinic_id_idx" ON "short_links"("clinic_id");

ALTER TABLE "short_links" ADD CONSTRAINT "short_links_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "short_links" ENABLE ROW LEVEL SECURITY;
