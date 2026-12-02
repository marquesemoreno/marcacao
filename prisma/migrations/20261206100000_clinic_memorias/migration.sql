-- Base interna da clínica para o Copiloto da Recepção (Prioridade 3, item 14).
CREATE TABLE "clinic_memorias" (
  "id" TEXT NOT NULL,
  "clinic_id" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "titulo" TEXT NOT NULL,
  "conteudo" TEXT NOT NULL,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criado_por" TEXT,
  "atualizado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "clinic_memorias_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "clinic_memorias_tipo_check" CHECK ("tipo" IN ('DECISAO', 'PROCESSO', 'CONTRATO', 'OUTRO'))
);
CREATE INDEX "clinic_memorias_clinic_id_ativo_idx" ON "clinic_memorias"("clinic_id", "ativo");
ALTER TABLE "clinic_memorias" ADD CONSTRAINT "clinic_memorias_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "clinic_memorias" ENABLE ROW LEVEL SECURITY;
