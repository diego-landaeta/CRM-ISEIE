-- ============================================================
-- 393: el seguimiento de WhatsApp de cada comercial (CRM-ISEIE#1186, gemela de CRM#1572)
-- ============================================================
-- Encargo de Dirección (15/12/2026): cada noche se recogen los chats del día y de
-- la última semana y, a primera hora, cada comercial tiene su lista: a quién
-- contestar, a quién volver a escribir y por qué.
--
-- Una fila por chat y DÍA: la foto de esa mañana. Se guarda (y no se calcula al
-- vuelo) por dos cosas que pide la tarea:
--   · el resumen para Dirección: seguimientos hechos y no hechos. `hecho_at` se
--     rellena en la vuelta siguiente con el primer mensaje del comercial después
--     de la foto;
--   · la segunda fase, con IA: en qué punto se quedó, qué objeción quedó abierta y
--     qué decirle (`ia_*`). La IA escribe en la fila de ese día; hasta entonces
--     van vacías y la pantalla enseña solo lo que se calcula.
--
-- Los chats que no están unidos a un prospecto no entran: no son clientes, o aún
-- no se sabe. Tampoco los grupos.
--
-- Plazo de conservación: las fotos de más de 90 días se borran en la misma vuelta
-- nocturna (los mensajes siguen en wa_mensajes, con su propio plazo).
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS wa_seguimiento (
  id                     SERIAL        PRIMARY KEY,
  fecha                  DATE          NOT NULL,
  user_id                INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversacion_id        INTEGER       NOT NULL REFERENCES wa_conversaciones(id) ON DELETE CASCADE,
  lead_id                INTEGER       REFERENCES leads(id) ON DELETE SET NULL,
  project_id             INTEGER       REFERENCES projects(id) ON DELETE SET NULL,
  -- contestar · volver_a_escribir · esperar · dejar_descansar
  que_toca               VARCHAR(20)   NOT NULL,
  prioridad              INTEGER       NOT NULL DEFAULT 0,
  motivo                 TEXT,
  ultimo_de              VARCHAR(10)   NOT NULL CHECK (ultimo_de IN ('cliente', 'comercial')),
  ultimo_at              TIMESTAMPTZ   NOT NULL,
  parada_horas           NUMERIC(8,1)  NOT NULL DEFAULT 0,
  espera_horas           NUMERIC(8,1),
  primera_respuesta_min  INTEGER,
  mediana_respuesta_min  INTEGER,
  respuestas             INTEGER       NOT NULL DEFAULT 0,
  intentos               INTEGER       NOT NULL DEFAULT 0,
  tipos                  JSONB         NOT NULL DEFAULT '{}'::jsonb,
  mensajes_ventana       INTEGER       NOT NULL DEFAULT 0,
  -- Segunda fase (IA): lo que se lee en el texto del chat.
  ia_punto               TEXT,
  ia_objecion            TEXT,
  ia_mensaje             TEXT,
  ia_evaluado_at         TIMESTAMPTZ,
  -- El primer mensaje del comercial a este chat después de la foto.
  hecho_at               TIMESTAMPTZ,
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (fecha, conversacion_id)
);
CREATE INDEX IF NOT EXISTS idx_wa_seguimiento_user_fecha ON wa_seguimiento (user_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_wa_seguimiento_fecha ON wa_seguimiento (fecha);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON wa_seguimiento TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE wa_seguimiento_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
