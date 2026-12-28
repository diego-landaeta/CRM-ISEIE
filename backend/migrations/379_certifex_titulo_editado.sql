-- El título del diploma, cambiado a mano antes de emitir (#1124).
--
-- ─────────────────────────────────────────────────────────────────────────────
-- POR QUÉ
--
-- Diego, 10/12: «que en el título del diploma se pueda cambiar el nombre». Hasta hoy
-- el diploma imprime el nombre del curso de Moodle, y solo se podía cambiar DESPUÉS de
-- emitir («Corregir el título», #1125). Con esto se revisa antes, en «Revisar datos
-- antes de aprobar», con el nombre, el DNI y el programa.
--
-- Se guarda con lo demás que se revisa a mano (migración 230), con quién y cuándo, y
-- al emitir va en el programa (`programa.titulacion`, Certifex#153). Sin título
-- cambiado (NULL) el diploma lleva el nombre del curso, como hasta ahora.
--
-- Solo añade una columna: ni borra ni cambia nada de lo que hay.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE certifex_solicitudes ADD COLUMN IF NOT EXISTS titulo_editado TEXT;

-- Lo mismo que admite Certifex: de 3 a 300 caracteres.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'certifex_solicitudes_titulo_editado_largo') THEN
    ALTER TABLE certifex_solicitudes ADD CONSTRAINT certifex_solicitudes_titulo_editado_largo
      CHECK (titulo_editado IS NULL OR char_length(titulo_editado) BETWEEN 3 AND 300);
  END IF;
END $$;
