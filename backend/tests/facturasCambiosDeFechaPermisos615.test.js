import { describe, it, expect, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * CRM#935 / CRM-ISEIE#615 · la migración de `invoice_cambios_fecha` da
 * permiso a crm_user/crm_iseie_user (revisión del PR #1121, Diego).
 *
 * Las migraciones las pasa `postgres`, así que la tabla nace suya. Sin el
 * GRANT, anotar un cambio de fecha o de número falla con permiso denegado.
 *
 * Contra la base, en una transacción que se deshace al final (mismo patrón
 * que avisosAlTutorPermisos.test.js).
 *
 *   npx vitest run tests/facturasCambiosDeFechaPermisos615.test.js
 */

process.env.LOG_LEVEL = 'silent';
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const { default: pool } = await import('../src/shared/config/db.js');

const FICHERO = fs.readdirSync(path.join(AQUI, '../migrations')).find((f) => /^\d+_cambios_de_fecha_factura\.sql$/.test(f));
const SQL = fs.readFileSync(path.join(AQUI, '../migrations', FICHERO), 'utf8');
const SIN_TRANSACCION = SQL.replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gim, '');
const ROLES = ['crm_user', 'crm_iseie_user'];

afterAll(async () => { await pool.end(); });

describe(`la migración ${FICHERO}`, () => {
  it('abre y cierra su propia transacción (lo que se le quita aquí)', () => {
    expect(SQL).toMatch(/^BEGIN;\r?$/m);
    expect(SQL).toMatch(/^COMMIT;\r?$/m);
  });

  it('da SELECT, INSERT sobre la tabla y USAGE, SELECT sobre su secuencia a crm_user y crm_iseie_user', async () => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      for (const r of ROLES) {
        const { rows } = await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [r]);
        if (!rows.length) await c.query(`CREATE ROLE ${r} NOLOGIN`);
        await c.query(`REVOKE ALL ON invoice_cambios_fecha FROM ${r}`);
        await c.query(`REVOKE ALL ON SEQUENCE invoice_cambios_fecha_id_seq FROM ${r}`);
      }
      // Dos veces: tiene que poder pasarse otra vez sin error.
      await c.query(SIN_TRANSACCION);
      await c.query(SIN_TRANSACCION);

      const { rows } = await c.query(
        `SELECT rolname AS rol,
                has_table_privilege(rolname, 'invoice_cambios_fecha', 'SELECT') AS leer,
                has_table_privilege(rolname, 'invoice_cambios_fecha', 'INSERT') AS anotar,
                has_sequence_privilege(rolname, 'invoice_cambios_fecha_id_seq', 'USAGE') AS secuencia_usar,
                has_sequence_privilege(rolname, 'invoice_cambios_fecha_id_seq', 'SELECT') AS secuencia_leer
           FROM pg_roles
          WHERE rolname = ANY($1::text[]) AND NOT rolsuper
          ORDER BY rolname`, [ROLES]);

      // Al menos uno de verdad (crm_iseie_user nunca es superusuario).
      expect(rows.map((r) => r.rol)).toContain('crm_iseie_user');
      for (const r of rows) {
        expect(r).toEqual({ rol: r.rol, leer: true, anotar: true, secuencia_usar: true, secuencia_leer: true });
      }
    } finally {
      await c.query('ROLLBACK').catch(() => {});
      c.release();
    }
  });

  it('el GRANT va para los dos roles', () => {
    const bloque = SQL.slice(SQL.lastIndexOf('DO $$'));
    for (const r of ROLES) {
      expect(bloque).toContain(`'${r}'`);
      expect(bloque).toContain(`GRANT SELECT, INSERT ON invoice_cambios_fecha TO ${r};`);
      expect(bloque).toContain(`GRANT USAGE, SELECT ON SEQUENCE invoice_cambios_fecha_id_seq TO ${r};`);
    }
  });
});

