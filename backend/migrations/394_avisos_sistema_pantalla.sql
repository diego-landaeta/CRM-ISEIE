-- 394 · A quién llegan los avisos del sistema y la lista blanca de pruebas, desde la pantalla (gemela de CRM#1275)
--
-- SOPORTE_EMAIL, SUSCRIPCION_AVISO_PARA y EMAIL_LISTA_BLANCA solo se tocaban
-- en el servidor. Ahora, en Configuración → «Avisos del sistema» (solo super
-- admin, `avisos_sistema.view`/`.edit`).
--
-- Una fila por ajuste, con el MISMO nombre que su variable del `.env`: si hay
-- fila, manda la pantalla; si no, el `.env`, que queda de reserva; y si
-- tampoco, no sale nada (como hoy). Quitar un ajuste en la pantalla es borrar
-- su fila. Aquí no hay claves secretas: son listas de correos.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS avisos_sistema (
  clave       TEXT PRIMARY KEY CHECK (clave IN ('SOPORTE_EMAIL', 'SUSCRIPCION_AVISO_PARA', 'EMAIL_LISTA_BLANCA', 'MCP_AVISO_EMAIL')),
  valor       TEXT NOT NULL,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE avisos_sistema IS 'Gemela de CRM#1275: a quién llegan los avisos del sistema y la lista blanca de pruebas, puesto en la pantalla. clave = nombre de la variable del .env; sin fila = el del servidor o, si tampoco, no sale nada.';

COMMIT;