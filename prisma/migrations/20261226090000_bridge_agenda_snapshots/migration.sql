-- Cópia da agenda da ponte (próximos 3 dias) para o lembrete sair quando ela cair. Tabela nova;
-- não mexe em dado existente. A linha é apagada depois da data da consulta (cron data-retention).
CREATE TABLE "bridge_agenda_snapshots" (
    "clinic_id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bridge_agenda_snapshots_pkey" PRIMARY KEY ("clinic_id","date")
);

ALTER TABLE "bridge_agenda_snapshots" ADD CONSTRAINT "bridge_agenda_snapshots_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "bridge_agenda_snapshots" ENABLE ROW LEVEL SECURITY;
