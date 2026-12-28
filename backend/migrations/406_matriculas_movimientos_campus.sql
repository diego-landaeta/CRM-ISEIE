-- ============================================================
-- 406 · Mover una matrícula y su venta a otro campus, sin SQL (CRM-ISEIE#845, gemela de CRM#1213)
-- ============================================================
-- Diego: «hoy lo hace soporte por SSH en producción, con copia previa y sin
-- que quede rastro en el CRM». Una matrícula metida en el campus equivocado
-- (o la venta de la que sale) solo se movía con un UPDATE a mano en la base.
--
-- Lo que mueve «Mover a otro campus» (mover-campus.service.js), todo en una
-- sola transacción:
--   · conversions.project_id  (la venta)
--   · matriculas.project_id   (la matrícula)
--   · las cuotas (conversion_installments) no tienen su propio project_id:
--     cuelgan de conversion_id y se mueven solas.
--
-- Lo que NO mueve, a propósito:
--   · una factura YA EMITIDA no cambia de campus ni de serie: lo emitido no
--     se toca. Si hace falta, se le hace su abono (invoices.anularEmitida) y
--     la ficha queda con «factura nueva pendiente» en el campus de destino,
--     como cualquier factura nueva;
--   · si el alumno ya estaba matriculado DE VERDAD en el Moodle del campus de
--     origen (matriculas_moodle.estado = 'hecha'): no existe en todo el CRM
--     una función para desmatricular de Moodle, así que esto se deja siempre
--     como una tarea del tablero, nunca a medias ni automático. Si aún no
--     estaba hecha, su fila de matriculas_moodle sí se puede mover sola (no ha
--     tocado Moodle de verdad todavía): vuelve a 'programada' en el campus
--     nuevo, para que el trabajo de cada hora la recalcule desde cero.
--
-- Esta tabla es el historial del movimiento, leído desde LAS DOS fichas (la de
-- la matrícula, por matricula_id; la de la venta, por conversion_id): quién,
-- cuándo, de qué campus a qué campus, el motivo, y qué pasó con la factura y
-- con Moodle. No se borra ni se edita, como el resto de historiales del CRM.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS matriculas_movimientos_campus (
  id                 SERIAL      PRIMARY KEY,
  matricula_id       INTEGER     NOT NULL REFERENCES matriculas(id) ON DELETE CASCADE,
  conversion_id      INTEGER     REFERENCES conversions(id) ON DELETE SET NULL,
  campus_origen_id   INTEGER     NOT NULL REFERENCES projects(id),
  campus_destino_id  INTEGER     NOT NULL REFERENCES projects(id),
  motivo             TEXT        NOT NULL,
  -- El abono de cada factura emitida en origen que se pidió abonar en este
  -- movimiento (puede haber más de una: venta a plazos). Array de
  -- { factura_id, abono_id, error? }. Vacío: no se pidió abonar ninguna.
  abonos_resultado   JSONB       NOT NULL DEFAULT '[]'::jsonb,
  -- Qué pasó con Moodle: { accion: 'sin_moodle' | 'movida_sola' | 'tarea' | 'error', tarea_id?, error? }.
  moodle_resultado   JSONB,
  user_id            INTEGER     REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matriculas_mov_campus_matricula  ON matriculas_movimientos_campus (matricula_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_matriculas_mov_campus_conversion ON matriculas_movimientos_campus (conversion_id, created_at DESC);

COMMENT ON TABLE matriculas_movimientos_campus IS
  'Historial de «Mover a otro campus» (CRM-ISEIE#845): quién, cuándo, de qué campus a qué campus, el motivo, y qué pasó con la factura emitida y con Moodle. Se lee desde la ficha de la matrícula y desde la de la venta.';

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON matriculas_movimientos_campus TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE matriculas_movimientos_campus_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;

