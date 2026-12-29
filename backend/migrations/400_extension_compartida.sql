-- 400 · Una extensión de Zadarma puede ser de varias personas (Diego, 23/12/2026)
--
-- Una empresa puede tener una sola extensión contratada y varias personas que
-- llaman. El índice único lo impedía. Quién hizo cada llamada se sabe por quién
-- pulsó el botón (`llamadas_pedidas`), no por la extensión.
--
-- Solo cambia el índice: ningún dato. Se puede pasar dos veces.

BEGIN;

DROP INDEX IF EXISTS uq_user_projects_zadarma_extension;
CREATE INDEX IF NOT EXISTS idx_user_projects_zadarma_extension
    ON user_projects (zadarma_extension, project_id)
    WHERE zadarma_extension IS NOT NULL AND active;

COMMIT;
