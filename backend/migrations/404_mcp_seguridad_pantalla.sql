-- 404 · La seguridad del MCP de Claude, desde la pantalla (#891, gemela de CRM#1277)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- Hasta ahora el código obligatorio al conectar, la caducidad de las URLs, las
-- alertas y a quién llegan, el máximo de filas y lo de Moodle solo se tocaban
-- en el servidor (MCP_CODIGO_*, MCP_TOKEN_*, MCP_ALERTA*, MCP_AVISO_EMAIL,
-- MCP_AUDITORIA_MESES, MCP_MAX_FILAS, MCP_MOODLE_*). Ahora, en Conexión → MCP
-- → «Seguridad» (solo super admin).
--
-- Una fila por ajuste, con el MISMO nombre que su variable del `.env`, para que
-- se lea igual: si hay fila, manda la pantalla; si no, el `.env`, que queda de
-- reserva; y si tampoco, el valor de siempre. Quitar un ajuste en la pantalla
-- es borrar su fila. Aquí no hay claves secretas: son números, sí/no, una
-- franja de horas y una lista de correos.
--
-- MCP_AVISO_EMAIL se muda aquí desde `avisos_sistema` (migración 398): tenía
-- su fila ahí porque esta pantalla todavía no existía. Si alguien ya lo
-- configuró desde Avisos del sistema, esa fila se copia aquí y se borra de
-- allí: desde esta migración solo se enseña en Avisos del sistema (con un
-- enlace) y se cambia de verdad en Conexión → MCP → Seguridad.
--
-- Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS mcp_ajustes (
  clave       TEXT PRIMARY KEY CHECK (clave ~ '^MCP_[A-Z_]+$'),
  valor       TEXT NOT NULL,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE mcp_ajustes IS '#891: ajustes de seguridad del MCP puestos en la pantalla (gemela de CRM#1277). clave = nombre de la variable del .env; sin fila = el del servidor o el de siempre.';

-- La fila de MCP_AVISO_EMAIL, si ya la había en Avisos del sistema.
INSERT INTO mcp_ajustes (clave, valor, updated_by, updated_at)
  SELECT clave, valor, updated_by, updated_at FROM avisos_sistema WHERE clave = 'MCP_AVISO_EMAIL'
  ON CONFLICT (clave) DO NOTHING;
DELETE FROM avisos_sistema WHERE clave = 'MCP_AVISO_EMAIL';

-- Que el CRM pueda usarla aunque la migración la pase postgres (como la 398).
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON mcp_ajustes TO %I', r);
    END IF;
  END LOOP;
END $$;

