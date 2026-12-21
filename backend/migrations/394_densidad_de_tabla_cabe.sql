-- Preferencias personales: que la densidad quepa en su columna
-- (gemela de la 138 de diego-landaeta/CRM).
--
-- `001_initial_schema.sql` creó `user_views.table_density` como VARCHAR(10)
-- con 'comfortable' por defecto, y 'comfortable' son once caracteres: el
-- valor por defecto no cabe en su propia columna. Cualquier inserción que no
-- diga la densidad se cae con 22001 (value too long), y el endpoint solo manda
-- los campos que cambian, así que guardar una preferencia daba un 500
-- (16/12/2026, revisión de producción por roles).
--
-- `theme_preference` también es VARCHAR(10); sus valores caben, pero se amplía
-- igual que en el 360.

ALTER TABLE user_views
  ALTER COLUMN table_density    TYPE VARCHAR(20),
  ALTER COLUMN theme_preference TYPE VARCHAR(20);

ALTER TABLE user_views
  ALTER COLUMN table_density SET DEFAULT 'comfortable';
