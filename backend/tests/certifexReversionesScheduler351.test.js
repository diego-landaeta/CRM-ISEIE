import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';

/**
 * #351 · El repaso de diplomas revertidos va en una tarea programada (no en la carga de una
 * pantalla: un GET no escribe). Con CERTIFEX_REVERSIONES_DISABLED=1 no da la vuelta; sin
 * Certifex conectado, la vuelta no hace nada (CRM-ISEIE#839); con él, cada 10 minutos y una
 * vuelta a los 2 minutos de arrancar.
 *
 *   npx vitest run tests/certifexReversionesScheduler351.test.js
 */
process.env.LOG_LEVEL = 'silent';
const latido = vi.hoisted(() => ({ vigilar: vi.fn() }));
vi.mock('../src/jobs/latido.js', () => latido);
vi.mock('../src/modules/certifex/certifex.revertir.js', () => ({ completarReversiones: vi.fn(async () => ({ apuntadas: 0 })) }));
const { startCertifexReversionesScheduler } = await import('../src/jobs/certifexReversionesScheduler.js');
const { completarReversiones } = await import('../src/modules/certifex/certifex.revertir.js');

afterEach(() => { vi.unstubAllEnvs(); latido.vigilar.mockClear(); });

describe('#351 · la tarea del repaso de reversiones', () => {
  // Gemela de CRM#1276: CERTIFEX_REVERSIONES_DISABLED ya no la deja sin programar: es el
  // interruptor de vigilar(), y se enciende o apaga desde la pantalla.
  // CRM-ISEIE#839 (gemela de CRM#1206): la conexión se pone desde la pantalla, así que se
  // programa siempre y la vuelta sin Certifex conectado no hace nada (ni llama a Certifex).
  it('sin Certifex conectado se programa, pero la vuelta no hace nada; su *_DISABLED va a vigilar()', async () => {
    vi.stubEnv('CERTIFEX_API_URL', '');
    vi.stubEnv('CERTIFEX_CRM_CLAVE', '');
    startCertifexReversionesScheduler();
    expect(latido.vigilar).toHaveBeenCalledTimes(1);
    expect(await latido.vigilar.mock.calls[0][2]()).toEqual({ sinCertifex: true });
    expect(completarReversiones).not.toHaveBeenCalled();
    latido.vigilar.mockClear();
    vi.stubEnv('CERTIFEX_API_URL', 'https://certifex.test');
    vi.stubEnv('CERTIFEX_CRM_CLAVE', 'cfx_crm_x');
    vi.stubEnv('CERTIFEX_REVERSIONES_DISABLED', '1');
    startCertifexReversionesScheduler();
    expect(latido.vigilar.mock.calls[0][4]).toMatchObject({ apagadaCon: 'CERTIFEX_REVERSIONES_DISABLED' });
  });

  it('con Certifex: cada 10 minutos, la primera a los 2 de arrancar, y la vuelta es el repaso', async () => {
    vi.stubEnv('CERTIFEX_API_URL', 'https://certifex.test');
    vi.stubEnv('CERTIFEX_CRM_CLAVE', 'cfx_crm_x');
    startCertifexReversionesScheduler();
    expect(latido.vigilar).toHaveBeenCalledTimes(1);
    const [nombre, , vuelta, cada, opts] = latido.vigilar.mock.calls[0];
    expect(nombre).toBe('certifex_reversiones');
    expect(cada).toBe(10 * 60 * 1000);
    expect(opts).toEqual({ apagadaCon: 'CERTIFEX_REVERSIONES_DISABLED', cadaCon: 'CERTIFEX_REVERSIONES_TICK_MS', alArrancarMs: 2 * 60 * 1000 });
    expect(await vuelta()).toEqual({ apuntadas: 0 });
    expect(completarReversiones).toHaveBeenCalledTimes(1);
  });

  it('arranca con el servidor, y su interruptor está en .env.example', () => {
    const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
    // En este CRM los trabajos arrancan desde una lista de [nombre, función].
    expect(app).toMatch(/\['diplomas revertidos', startCertifexReversionesScheduler\]/);
    expect(fs.readFileSync(new URL('../.env.example', import.meta.url), 'utf8')).toContain('CERTIFEX_REVERSIONES_DISABLED');
  });
});
