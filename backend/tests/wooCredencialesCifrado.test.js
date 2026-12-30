import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  CRM-ISEIE#844, revisión de Diego: dos arreglos sobre el cifrado perezoso de
  wc_credentials.

  1) descifrarCampo (el cifrado perezoso de una fila todavía en claro) solo
     debe pisar la columna en claro si sigue siendo exactamente la que se
     acaba de leer: si alguien guardó una clave nueva mientras tanto
     (upsertCreds), no hay que pisarla con la vieja (condición de carrera).
  2) upsertCreds no debe perder el secreto cuando el body no trae uno nuevo y
     la fila todavía no se había migrado (nunca se había leído con getCreds):
     antes de vaciar la columna en claro, hay que forzar el cifrado perezoso.

  Sin base de datos: `query` es un doble que apunta lo que se le manda.
*/

vi.mock('../src/shared/config/db.js', () => ({
  getClient: vi.fn(),
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
}));

const { query } = await import('../src/shared/config/db.js');
const { encrypt } = await import('../src/shared/utils/crypto.js');
const wc = await import('../src/modules/woocommerce/wc.model.js');

beforeEach(() => {
  query.mockReset();
  query.mockImplementation(async () => ({ rows: [], rowCount: 0 }));
});

describe('wc.model · cifrado perezoso: condición de carrera (hallazgo de Diego)', () => {
  it('el UPDATE de migración lleva el valor en claro como condición, no solo project_id', async () => {
    query.mockImplementation(async (sql) => {
      if (/SELECT \* FROM wc_credentials WHERE project_id/.test(sql)) {
        return {
          rows: [{
            project_id: 10, consumer_secret: 'cs_vieja',
            consumer_secret_encrypted: null, consumer_secret_iv: null, consumer_secret_auth_tag: null,
            wp_app_password: '', wp_app_password_encrypted: null, wp_app_password_iv: null, wp_app_password_auth_tag: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    await wc.getCreds(10);
    const update = query.mock.calls.find(([sql]) => /UPDATE wc_credentials SET consumer_secret_encrypted/.test(sql));
    expect(update).toBeTruthy();
    const [sql, params] = update;
    expect(sql).toMatch(/AND consumer_secret = \$5/);
    expect(params[3]).toBe(10);          // project_id
    expect(params[4]).toBe('cs_vieja');  // el valor en claro que se acaba de leer, como guarda
  });
});

describe('wc.model · upsertCreds no pierde el secreto (hallazgo de Diego)', () => {
  it('fila nunca migrada + body sin secreto nuevo: no pierde el secreto', async () => {
    const yaCifrado = encrypt('cs_real');
    let migrada = false;
    query.mockImplementation(async (sql) => {
      if (/SELECT \* FROM wc_credentials WHERE project_id/.test(sql)) {
        return migrada
          ? {
              rows: [{
                project_id: 10, consumer_secret: '',
                consumer_secret_encrypted: yaCifrado.encrypted, consumer_secret_iv: yaCifrado.iv, consumer_secret_auth_tag: yaCifrado.authTag,
                wp_app_password: '', wp_app_password_encrypted: null, wp_app_password_iv: null, wp_app_password_auth_tag: null,
              }],
              rowCount: 1,
            }
          : {
              rows: [{
                project_id: 10, consumer_secret: 'cs_real',
                consumer_secret_encrypted: null, consumer_secret_iv: null, consumer_secret_auth_tag: null,
                wp_app_password: '', wp_app_password_encrypted: null, wp_app_password_iv: null, wp_app_password_auth_tag: null,
              }],
              rowCount: 1,
            };
      }
      if (/UPDATE wc_credentials SET consumer_secret_encrypted/.test(sql)) {
        migrada = true;
        return { rows: [], rowCount: 1 };
      }
      if (/INSERT INTO wc_credentials/.test(sql)) {
        return {
          rows: [{
            project_id: 10, consumer_secret: '',
            consumer_secret_encrypted: yaCifrado.encrypted, consumer_secret_iv: yaCifrado.iv, consumer_secret_auth_tag: yaCifrado.authTag,
            wp_app_password: '', wp_app_password_encrypted: null, wp_app_password_iv: null, wp_app_password_auth_tag: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });

    const resultado = await wc.upsertCreds(10, { store_url: 'https://tienda.test', consumer_key: 'ck_nueva', active: true });

    const migracion = query.mock.calls.findIndex(([sql]) => /UPDATE wc_credentials SET consumer_secret_encrypted/.test(sql));
    const upsert = query.mock.calls.findIndex(([sql]) => /INSERT INTO wc_credentials/.test(sql));
    expect(migracion).toBeGreaterThanOrEqual(0);
    expect(upsert).toBeGreaterThan(migracion);
    // El secreto real, de principio a fin: ni se perdió en claro ni quedó sin cifrar.
    expect(resultado.consumer_secret).toBe('cs_real');
  });
});

describe('wc.model · upsertCreds limpia last_test_status (revisión, CRM-ISEIE#844)', () => {
  it('el UPSERT resetea last_test_status/last_test_message/last_test_at', async () => {
    await wc.upsertCreds(10, { store_url: 'https://tienda.test', consumer_key: 'ck_nueva', active: true });
    const upsert = query.mock.calls.find(([sql]) => /INSERT INTO wc_credentials/.test(sql));
    expect(upsert).toBeTruthy();
    const [sql] = upsert;
    expect(sql).toMatch(/last_test_status = NULL/);
    expect(sql).toMatch(/last_test_message = NULL/);
    expect(sql).toMatch(/last_test_at = NULL/);
  });
});

describe('wc.model · listaParaAutoSync', () => {
  it('descifra cada fila antes de dársela al scheduler', async () => {
    query.mockImplementation(async (sql) => {
      if (/SELECT \* FROM wc_credentials WHERE active = true AND auto_sync_enabled = true/.test(sql)) {
        return {
          rows: [{
            project_id: 1, consumer_secret: 'cs_en_claro',
            consumer_secret_encrypted: null, consumer_secret_iv: null, consumer_secret_auth_tag: null,
            wp_app_password: '', wp_app_password_encrypted: null, wp_app_password_iv: null, wp_app_password_auth_tag: null,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const [creds] = await wc.listaParaAutoSync();
    expect(creds.consumer_secret).toBe('cs_en_claro');
  });
});