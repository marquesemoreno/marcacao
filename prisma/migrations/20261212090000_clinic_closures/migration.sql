-- Dias fechados da clínica (feriado municipal, ponto facultativo, recesso). Tabela nova, nada existente muda.
CREATE TABLE "clinic_closures" (
    "id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clinic_closures_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "clinic_closures_clinic_id_date_key" ON "clinic_closures"("clinic_id", "date");

ALTER TABLE "clinic_closures" ADD CONSTRAINT "clinic_closures_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "clinic_closures" ADD CONSTRAINT "clinic_closures_label_check" CHECK ("label" IS NULL OR char_length("label") <= 60);

ALTER TABLE "clinic_closures" ENABLE ROW LEVEL SECURITY;
