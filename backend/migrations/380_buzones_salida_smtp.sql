-- Migración 380: servidor de salida (SMTP) y copia en «Enviados» por buzón,
-- configurable desde la pantalla (CRM-ISEIE#1056, gemela de CRM#1274).
--
-- El envío hoy es un único buzón global leído del .env (CRM#1274, solo lo usa
-- «avisar al tutor»); aquí se generaliza a CUALQUIER buzón de los que ya
-- conecta el panel (migración 335): cada uno puede tener su propio servidor
-- de salida, con la MISMA clave que su conexión de lectura salvo que se
-- guarde una propia.
--
-- Nada cifrado aparte: el servidor/puerto/seguridad/usuario/clave de salida
-- se guardan dentro del mismo `cifrado` que ya tiene la conexión de lectura
-- (claves nuevas y opcionales smtp_host/smtp_puerto/smtp_seguridad/
-- smtp_usuario/smtp_clave) — sigue siendo un solo blob AES-256-GCM, no hace
-- falta otra columna cifrada. Lo que se añade aquí va todo en claro: no es
-- secreto.
--
-- Reaplicable: todo con IF NOT EXISTS.

BEGIN;

ALTER TABLE correo_buzones
  ADD COLUMN IF NOT EXISTS copia_en_enviados      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ultima_prueba_envio_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ultimo_resultado_envio VARCHAR(20),
  ADD COLUMN IF NOT EXISTS ultimo_error_envio     TEXT;

COMMENT ON COLUMN correo_buzones.cifrado IS
  'JSON {host, puerto, usuario, clave} (lectura IMAP) + opcional {smtp_host, smtp_puerto, smtp_seguridad, smtp_usuario, smtp_clave} (salida; sin smtp_usuario/smtp_clave = misma clave que la lectura), cifrado con ENCRYPTION_KEY. Nunca sale por la API.';
COMMENT ON COLUMN correo_buzones.copia_en_enviados IS
  'Si, al mandar por este buzón, se deja también una copia en su carpeta «Enviados» por IMAP (CRM-ISEIE#1056).';
COMMENT ON COLUMN correo_buzones.ultimo_resultado_envio IS
  'Resultado de la última «Probar envío» de este buzón (CRM-ISEIE#1056), separado del de lectura (ultimo_resultado).';

COMMIT;