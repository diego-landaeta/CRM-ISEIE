import { describe, it, expect } from 'vitest';
import { listLeadsSchema } from '../src/modules/leads/lead.validation.js';

/**
 * Gemela de CRM#1406 (QA de la tanda 4 del 360): `dateFrom=2026-13-45` pasaba la
 * validación (solo miraba la forma AAAA-MM-DD) y PostgreSQL respondía 500 con
 * «date/time field value out of range». La lista de Clientes lo manda tal cual
 * desde `?from=` de la URL. Ahora una fecha que no existe es un 400.
 *
 *   npx vitest run tests/leadsFechaImposible.test.js
 */
const conCampus = (x) => ({ projectId: '1115', ...x });

describe('Lista de prospectos y clientes · fechas imposibles (#1388)', () => {
  it.each(['2026-13-45', '2026-02-30', '2026-00-10', '2025-02-29'])('%s no vale', (f) => {
    expect(listLeadsSchema.safeParse(conCampus({ dateFrom: f })).success).toBe(false);
    expect(listLeadsSchema.safeParse(conCampus({ dateTo: f })).success).toBe(false);
  });

  it.each(['2026-12-09', '2024-02-29', '2026-01-31'])('%s vale', (f) => {
    expect(listLeadsSchema.safeParse(conCampus({ dateFrom: f, dateTo: f })).success).toBe(true);
  });
});
