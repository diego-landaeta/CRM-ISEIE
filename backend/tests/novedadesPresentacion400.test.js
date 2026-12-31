import { describe, expect, it, vi } from 'vitest';

/* La 4.0.0 se manda con su presentación maquetada, cada perfil con la suya (Diego, 31/12/2026). */
vi.mock('../src/shared/config/db.js', () => ({ query: vi.fn(), default: { query: vi.fn() } }));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn() }));
const { correoDe, pdf, presentacion } = await import('../src/modules/novedades/novedades.service.js');
const { versionDe } = await import('../src/modules/novedades/versiones.js');
const { versionPara } = await import('../src/modules/novedades/novedades.para.js');

describe('la presentación de la 4.0.0', () => {
  it('cada perfil, la suya; con varios roles manda el que más ve', () => {
    const [todo, admin, gestora, redactor] = [null, ['admin'], ['gestor'], ['tutor_redactor']].map((r) => presentacion('4.0.0', r));
    for (const b of [todo, admin, gestora, redactor]) expect(b.subarray(0, 5).toString()).toBe('%PDF-');
    expect(redactor.length).toBeLessThan(gestora.length);
    expect(presentacion('4.0.0', ['lider_equipo']).equals(gestora)).toBe(true);
    expect(presentacion('4.0.0', ['tutor_redactor', 'gestor']).equals(gestora)).toBe(true);
  });

  it('sin presentación para ese rol o esa versión, el PDF de siempre', async () => {
    expect(presentacion('4.0.0', ['colaborador'])).toBeNull();
    expect(presentacion('../../x', null)).toBeNull();
    expect((await pdf('4.0.1', ['gestor'])).buffer.length).toBeGreaterThan(1000);
    expect((await pdf('4.0.0', ['gestor'])).buffer.equals(presentacion('4.0.0', ['gestor']))).toBe(true);
  });

  it('el correo dice que es la del rediseño y el redactor solo lee lo suyo', () => {
    const { asunto, html } = correoDe(versionPara(versionDe('4.0.0'), ['tutor_redactor']), 'Ana');
    expect(asunto).toContain('versión 4.0.0, la del rediseño');
    expect(html).toContain('Todo tu menú, abierto');
    expect(html).not.toContain('Facturas');
  });
});
