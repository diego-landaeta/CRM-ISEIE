import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import supertest from 'supertest';

/**
 * El instalador de la app de WhatsApp lo baja el navegador (30/12): sin sesión,
 * con una firma de 15 minutos en la dirección. Sin ella, ni un byte.
 *
 *   npx vitest run tests/whatsappInstalador.test.js
 */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-instalador-'));
const EXE = path.join(DIR, 'WhatsApp-CRM-Setup.exe');
const antes = { inst: process.env.WA_APP_INSTALADOR, jwt: process.env.JWT_SECRET };
process.env.WA_APP_INSTALADOR = EXE;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'solo-para-pruebas';

const { firmaDelInstalador, firmaDelInstaladorValida } = await import('../src/modules/whatsapp-app/instalador.firma.js');
const { default: modulo } = await import('../src/modules/whatsapp-app/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const pedir = (q = '') => supertest(app).get(`${modulo.prefix}/instalador${q}`);
const partes = (f) => Object.fromEntries(new URLSearchParams(f));

beforeAll(() => fs.writeFileSync(EXE, 'MZ de mentira'));
afterAll(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  for (const [k, v] of [['WA_APP_INSTALADOR', antes.inst], ['JWT_SECRET', antes.jwt]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

describe('el instalador con enlace firmado', () => {
  it('con la firma se baja entero y como archivo', async () => {
    const r = await pedir(`?${firmaDelInstalador()}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('attachment; filename="WhatsApp-CRM-Setup.exe"');
    expect(Number(r.headers['content-length'])).toBe(fs.statSync(EXE).size);
  });

  it('una descarga cortada se puede reanudar', async () => {
    const r = await pedir(`?${firmaDelInstalador()}`).set('Range', 'bytes=3-');
    expect(r.status).toBe(206);
  });

  it('sin firma, inventada, estirada o caducada: 403', async () => {
    const { exp, sig } = partes(firmaDelInstalador());
    const vieja = firmaDelInstalador(Date.now() - 16 * 60 * 1000);
    for (const q of ['', '?exp=9999999999&sig=x', `?exp=${Number(exp) + 60}&sig=${sig}`, `?${vieja}`]) {
      const r = await pedir(q);
      expect(r.status, q).toBe(403);
      expect(r.body.code).toBe('ENLACE_CADUCADO');
    }
  });

  it('vale 15 minutos justos', () => {
    const t = 1_800_000_000_000;
    const f = partes(firmaDelInstalador(t));
    expect(firmaDelInstaladorValida(f, t + 15 * 60 * 1000)).toBe(true);
    expect(firmaDelInstaladorValida(f, t + 15 * 60 * 1000 + 1)).toBe(false);
  });

  it('el enlace solo se da con sesión', async () => {
    expect((await supertest(app).get(`${modulo.prefix}/descarga-enlace`)).status).toBe(401);
  });
});
