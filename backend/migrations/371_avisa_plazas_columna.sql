-- La columna `commercial_steps.avisa_plazas` (gemela de la 154 del 360,
-- «las plazas no las lleva el CRM: solo avisa de que hay que mirarlas»).
--
-- La Cola del día y el Proceso la leen, y existe en producción y en staging,
-- pero ninguna migración de este repo la creaba: en una base montada solo con
-- las migraciones (la de pruebas, la de un campus nuevo) esas pantallas daban
-- 500. Lo vio Hugo al portar la tanda 8 (CRM#1392).
--
-- Solo la columna, y sin tocar datos: donde ya existe no cambia nada, y los
-- pasos que avisan de las plazas ya están marcados.

ALTER TABLE commercial_steps
  ADD COLUMN IF NOT EXISTS avisa_plazas BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN commercial_steps.avisa_plazas IS
  'Este paso manda un mensaje que dice cuantas plazas quedan: el CRM recuerda comprobarlo fuera, no lo calcula.';
