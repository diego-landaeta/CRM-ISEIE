import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import supertest from 'supertest';

/** #1329 · El programa del contador se baja con una firma de 15 minutos, cada sistema con la suya. */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'horas-instalador-'));
const CLAVES = ['HORAS_INSTALADORES', 'HORAS_ACTIVO', 'JWT_SECRET'];
const antes = Object.fromEntries(CLAVES.map((k) => [k, process.env[k]]));
process.env.HORAS_INSTALADORES = DIR;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'solo-para-pruebas';

const { instaladores } = await import('../src/modules/horas/horas.instalador.js');
const { firmaDelInstalador } = await import('../src/modules/whatsapp-app/instalador.firma.js');
const { default: modulo } = await import('../src/modules/horas/index.js');
const { RUTAS_DEL_COLABORADOR, RUTAS_DEL_TUTOR_REDACTOR } = await import('../src/shared/utils/roles.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const pedir = (ruta) => supertest(app).get(`${modulo.prefix}${ruta}`);

beforeAll(() => fs.writeFileSync(path.join(DIR, 'Contador-de-horas.AppImage'), 'programa de mentira'));
beforeEach(() => { process.env.HORAS_ACTIVO = '1'; });
afterAll(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  for (const k of CLAVES) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
});

describe('el programa del contador', () => {
  it('solo salen los que están subidos, y con su firma se bajan enteros', async () => {
    const lista = instaladores();
    expect(lista.map((i) => i.sistema)).toEqual(['linux']);
    const r = await pedir(`/instalador/linux?${lista[0].firma}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('filename="Contador-de-horas.AppImage"');
    expect(Number(r.headers['content-length'])).toBe(19);
  });

  it('sin firma, caducada, de otro sistema o de la app de WhatsApp: 403', async () => {
    const firmas = ['', firmaDelInstalador(Date.now() - 16 * 60 * 1000, 'horas-linux'), firmaDelInstalador(Date.now(), 'horas-windows'), firmaDelInstalador()];
    for (const f of firmas) expect((await pedir(`/instalador/linux?${f}`)).status, f).toBe(403);
  });

  it('un sistema que no existe, el que falta o el módulo apagado: 404', async () => {
    expect((await pedir('/instalador/constructor')).status).toBe(404);
    const windows = `/instalador/windows?${firmaDelInstalador(Date.now(), 'horas-windows')}`;
    expect((await pedir(windows)).body.code).toBe('SIN_INSTALADOR');
    delete process.env.HORAS_ACTIVO;
    expect((await pedir(`/instalador/linux?${firmaDelInstalador(Date.now(), 'horas-linux')}`)).status).toBe(404);
  });

  it('la lista pide sesión', async () => {
    expect((await pedir('/instaladores')).status).toBe(401);
  });

  it('el colaborador y el tutor redactor llegan a la lista, y siguen sin llegar a la del equipo', () => {
    for (const rutas of [RUTAS_DEL_COLABORADOR, RUTAS_DEL_TUTOR_REDACTOR]) {
      expect(rutas.some((r) => r.test('/api/horas/instaladores'))).toBe(true);
      expect(rutas.some((r) => r.test('/api/horas/equipo'))).toBe(false);
    }
  });
});
