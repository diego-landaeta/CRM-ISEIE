-- 375 · Impago: aviso a la comercial el día que vence una cuota y suspensión
-- automática en Moodle a los 2 días, con reactivación al pagar (CRM-ISEIE#1028, gemela de CRM#1439,
-- encargo de Carlos del 07/12, tablero #1394).
--
-- Solo añade. Se puede pasar dos veces. Nada se enciende solo: cada campus
-- empieza «apagado» y se enciende desde Finanzas › Impagos y suspensiones.

BEGIN;

-- Cómo va cada campus. Sin fila = apagado.
--   modo: 'apagado' · 'avisos' (avisa a la comercial y dice qué suspendería,
--         sin tocar Moodle) · 'suspender' (avisa y suspende de verdad).
--   dias_gracia: días desde el vencimiento (o la fecha acordada) hasta suspender.
--   desde: solo se suspende por cuotas que vencen a partir de este día (el día
--          que se encendió «suspender»): lo atrasado de antes lo mira una persona.
--   correo_facturacion: el correo al que escribe el alumno suspendido. Vacío =
--          el de la sociedad emisora del campus.
--   tope_diario: como mucho, tantas suspensiones al día en el campus; las demás
--          se avisan para que las mire una persona.
CREATE TABLE IF NOT EXISTS impago_ajustes (
  project_id         INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  modo               VARCHAR(12) NOT NULL DEFAULT 'apagado'
                       CHECK (modo IN ('apagado', 'avisos', 'suspender')),
  dias_gracia        SMALLINT NOT NULL DEFAULT 2 CHECK (dias_gracia BETWEEN 1 AND 30),
  desde              DATE,
  correo_facturacion VARCHAR(255),
  tope_diario        SMALLINT NOT NULL DEFAULT 20 CHECK (tope_diario BETWEEN 1 AND 500),
  updated_by         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- En cada cuota: el aviso del día que vence, el acuerdo con fecha nueva y por
-- qué no se suspendió (una vez por cuota).
ALTER TABLE conversion_installments
  ADD COLUMN IF NOT EXISTS aviso_vence_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acuerdo_fecha DATE,
  ADD COLUMN IF NOT EXISTS acuerdo_nota VARCHAR(300),
  ADD COLUMN IF NOT EXISTS acuerdo_por INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS acuerdo_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS impago_omitida_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS impago_omitida_motivo VARCHAR(300),
  -- Lo que se arregla solo (Moodle sin conectar o caído, plugin sin la 1.18.1,
  -- cuenta que aún no existe, tope del día, cobro sin asociar) se vuelve a mirar
  -- al día siguiente; lo que decide una persona (fecha rara, ya suspendida por
  -- otra cosa, modo «avisos»), no.
  ADD COLUMN IF NOT EXISTS impago_omitida_reintentar BOOLEAN NOT NULL DEFAULT false;

-- Las suspensiones que hizo el CRM. Solo estas se reactivan solas.
--   estado: 'activa' · 'reactivada' (la reactivó el CRM al pagar) ·
--           'a_mano' (alguien la reactivó o cambió el motivo en Moodle: el CRM
--           ya no la toca, solo avisa).
CREATE TABLE IF NOT EXISTS impago_suspensiones (
  id               SERIAL PRIMARY KEY,
  project_id       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lead_id          INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  conversion_id    INTEGER REFERENCES conversions(id) ON DELETE SET NULL,
  installment_id   INTEGER REFERENCES conversion_installments(id) ON DELETE SET NULL,
  moodle_user_id   INTEGER NOT NULL,
  cursos           SMALLINT,
  -- El «desde» del campus al suspender: al reactivar solo cuentan las cuotas desde
  -- ese día, aunque después se apague el campus (y su «desde» se borre).
  desde            DATE,
  estado           VARCHAR(12) NOT NULL DEFAULT 'activa'
                     CHECK (estado IN ('activa', 'reactivada', 'a_mano')),
  suspendida_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reactivada_at    TIMESTAMPTZ,
  nota             TEXT
);
-- Una sola suspensión activa por alumno y campus.
CREATE UNIQUE INDEX IF NOT EXISTS impago_suspensiones_una_activa
  ON impago_suspensiones (lead_id, project_id) WHERE estado = 'activa';
CREATE INDEX IF NOT EXISTS impago_suspensiones_proyecto ON impago_suspensiones (project_id, estado);

-- El historial, para la ficha y para la vista de Finanzas.
--   tipo: 'vence' · 'acuerdo' · 'acuerdo_quitado' · 'suspendida' · 'se_suspenderia'
--         · 'sin_suspender' · 'reactivada' · 'reactivar_a_mano' · 'error'
CREATE TABLE IF NOT EXISTS impago_eventos (
  id             SERIAL PRIMARY KEY,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lead_id        INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  conversion_id  INTEGER REFERENCES conversions(id) ON DELETE SET NULL,
  installment_id INTEGER REFERENCES conversion_installments(id) ON DELETE SET NULL,
  tipo           VARCHAR(20) NOT NULL,
  detalle        TEXT,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS impago_eventos_lead ON impago_eventos (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS impago_eventos_proyecto ON impago_eventos (project_id, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON impago_ajustes, impago_suspensiones, impago_eventos TO crm_user;
    GRANT USAGE, SELECT ON SEQUENCE impago_suspensiones_id_seq, impago_eventos_id_seq TO crm_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_iseie_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON impago_ajustes, impago_suspensiones, impago_eventos TO crm_iseie_user;
    GRANT USAGE, SELECT ON SEQUENCE impago_suspensiones_id_seq, impago_eventos_id_seq TO crm_iseie_user;
  END IF;
END $$;

COMMIT;
