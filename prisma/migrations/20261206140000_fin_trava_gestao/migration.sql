-- Trava do BPO: gestão da clínica não cadastra no Balanço e na Precificação deste cliente.
CREATE TABLE "fin_travas_gestao" (
  "entidade_id" TEXT NOT NULL,
  "criado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fin_travas_gestao_pkey" PRIMARY KEY ("entidade_id")
);
ALTER TABLE "fin_travas_gestao" ADD CONSTRAINT "fin_travas_gestao_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_travas_gestao" ENABLE ROW LEVEL SECURITY;
