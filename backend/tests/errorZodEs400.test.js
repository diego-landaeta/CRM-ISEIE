import { describe, it, expect } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import { z } from 'zod';

/**
 * Un `schema.parse(...)` de Zod que no pasa salía como «Error interno del
 * servidor» (500): convocatorias, pasos del proceso, mensajes internos y canales,
 * con cualquier dato incompleto (revisión por roles del 16/12/2026). Ahora es el
 * 400 de siempre, con el motivo y el campo. Y un «no configurado» de Brevo o de
 * Stripe es un 409 que se lee, no un 500.
 *
 *   npx vitest run tests/errorZodEs400.test.js
 */

const { errorHandler, desdeZod } = await import('../src/shared/middleware/errorHandler.js');
const { AppError } = await import('../src/shared/utils/AppError.js');

const app = express();
app.use(express.json());
app.post('/zod', (req, _res, next) => {
  try { z.object({ nombre: z.string() }).parse(req.body); } catch (e) { next(e); }
});
app.post('/zod-texto', (req, _res, next) => {
  try { z.object({ n: z.number().min(5, 'Tiene que ser 5 o más') }).parse(req.body); } catch (e) { next(e); }
});
app.post('/roto', (_req, _res, next) => next(new Error('algo roto de verdad')));
app.use(errorHandler);
const request = supertest(app);

describe('Errores de validación de Zod', () => {
  it('un dato que falta es un 400 que dice cuál, en español', async () => {
    const r = await request.post('/zod').send({});
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_ERROR');
    expect(r.body.error).toContain('Falta un dato obligatorio');
    expect(r.body.error).toContain('nombre');
  });

  it('el mensaje propio del esquema llega tal cual', async () => {
    const r = await request.post('/zod-texto').send({ n: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error).toContain('Tiene que ser 5 o más');
  });

  it('un error de verdad sigue siendo un 500', async () => {
    expect((await request.post('/roto').send({})).status).toBe(500);
  });

  it('lo que no es de Zod no se toca', () => {
    const e = new AppError('x', 409, 'Y');
    expect(desdeZod(e)).toBe(e);
    expect(desdeZod(undefined)).toBe(undefined);
  });
});
