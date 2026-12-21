-- Migración 366: cómo va la lectura de cada buzón de correo (CRM-ISEIE#879,
-- gemela de CRM#1261). En el 360 es la 359.
--
-- Si cambia la contraseña de un buzón de Hostinger o su servidor no contesta,
-- la lectura programada (`correoEntranteScheduler`) fallaba cada media hora y no
-- se enteraba nadie: lo que llegaba a ese buzón dejaba de entrar en la Bandeja.
-- `correo_buzones` solo guardaba la ÚLTIMA lectura (`ultima_lectura_at`,
-- `ultimo_resultado`, `ultimo_error`), y con eso no se sabe desde cuándo falla,
-- cuántas veces seguidas, ni cuándo fue la última buena.
--
-- Lo que se añade:
--   · `ultima_lectura_ok_at`: la última vez que se leyó bien.
--   · `falla_desde`: la primera de la racha de fallos (NULL si lee bien).
--   · `fallos_seguidos`: cuántas lecturas seguidas han fallado. A las 2 se
--     avisa por la campana a quien gestiona los buzones de ese campus.
--   · `tipo_fallo`: 'clave' (el servidor rechaza usuario o contraseña) o
--     'conexion' (no contesta, no se encuentra, TLS…). Cambia el texto del aviso.
--   · `proximo_intento_at`: mientras falla, la lectura programada espera hasta
--     aquí (1 h, 2 h, 4 h…): no se insiste con una contraseña mala contra
--     Hostinger, que acaba bloqueando la IP.
--
-- El aviso en sí vive en `admin_notifications` (tipo `buzon_sin_leer`), como los
-- demás; no hace falta nada más. La contraseña no se toca ni se guarda aquí.
--
-- Idempotente: todo con IF NOT EXISTS.

BEGIN;

ALTER TABLE correo_buzones
  ADD COLUMN IF NOT EXISTS ultima_lectura_ok_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS falla_desde          TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fallos_seguidos      INTEGER     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tipo_fallo           VARCHAR(20),
  ADD COLUMN IF NOT EXISTS proximo_intento_at   TIMESTAMPTZ;

-- Lo que ya se sabe: un buzón cuya última lectura fue buena, se leyó bien entonces.
UPDATE correo_buzones
   SET ultima_lectura_ok_at = ultima_lectura_at
 WHERE ultimo_resultado = 'ok' AND ultima_lectura_ok_at IS NULL;

COMMENT ON COLUMN correo_buzones.ultima_lectura_ok_at IS
  'CRM-ISEIE#879: la última vez que el buzón se leyó bien.';
COMMENT ON COLUMN correo_buzones.falla_desde IS
  'CRM-ISEIE#879: desde cuándo falla la lectura (la primera de la racha). NULL si lee bien.';
COMMENT ON COLUMN correo_buzones.fallos_seguidos IS
  'CRM-ISEIE#879: lecturas seguidas con fallo. A partir de 2 se avisa por la campana.';
COMMENT ON COLUMN correo_buzones.tipo_fallo IS
  'CRM-ISEIE#879: clave (usuario o contraseña rechazados) o conexion (servidor caído, no encontrado, TLS).';
COMMENT ON COLUMN correo_buzones.proximo_intento_at IS
  'CRM-ISEIE#879: mientras falla, la lectura programada no vuelve a intentarlo antes de esto.';

COMMIT;
