-- CreateTable
CREATE TABLE "clinical_indications" (
    "id" TEXT NOT NULL,
    "clinic_id" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "patient_name" TEXT NOT NULL,
    "phone" TEXT,
    "doctor_name" TEXT,
    "kind" TEXT NOT NULL,
    "description" TEXT,
    "value_centavos" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ABERTA',
    "resolved_by" TEXT,
    "loss_reason" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clinical_indications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "clinical_indications_clinic_id_status_idx" ON "clinical_indications"("clinic_id", "status");

-- CreateIndex
CREATE INDEX "clinical_indications_clinic_id_day_idx" ON "clinical_indications"("clinic_id", "day");

-- RLS (trava de segurança: o app conecta como dono do banco e não é afetado)
ALTER TABLE "clinical_indications" ENABLE ROW LEVEL SECURITY;
