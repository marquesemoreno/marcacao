-- Presença no Google: só o placeId da clínica e o termo de busca das vizinhas (sem dado de
-- paciente; nota e avaliações não são guardadas, pelos termos do Google).
CREATE TABLE "clinic_google_places" (
    "clinic_id" TEXT NOT NULL,
    "place_id" TEXT NOT NULL,
    "search_term" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "clinic_google_places_pkey" PRIMARY KEY ("clinic_id"),
    CONSTRAINT "clinic_google_places_place_id_len" CHECK (char_length("place_id") BETWEEN 10 AND 300),
    CONSTRAINT "clinic_google_places_search_term_len" CHECK (char_length("search_term") BETWEEN 2 AND 60)
);

ALTER TABLE "clinic_google_places" ADD CONSTRAINT "clinic_google_places_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "clinic_google_places" ENABLE ROW LEVEL SECURITY;
