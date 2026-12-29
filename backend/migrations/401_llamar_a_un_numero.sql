-- 401 · Llamar desde el CRM a un número escrito a mano (Diego, 23/12/2026).
-- Hasta ahora cada llamada pedida era de una ficha. Al escribir un número puede no
-- haber ficha: se apunta igual (quién y a qué número) para saber de quién es la
-- llamada cuando Zadarma avise de que ha terminado. Se puede pasar dos veces.
ALTER TABLE llamadas_pedidas ALTER COLUMN lead_id DROP NOT NULL;
