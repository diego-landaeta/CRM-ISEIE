import { describe, expect, it, vi } from 'vitest';

/* La 4.0.0 se manda con su presentación maquetada, cada perfil con la suya (Diego, 31/12/2026). */
const query = vi.fn();
vi.mock('../src/shared/config/db.js', () => ({ query: (...a) => query(...a), default: { query: vi.fn() } }));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn() }));
const { correoDe, destinatarios, pdf, presentacion } = await import('../src/modules/novedades/novedades.service.js');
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

  it('va a administración, gestoras y tutores redactores; ni a colaboradores ni a soporte', async () => {
    const fila = (id, role, roles_extra = []) => ({ id, nombre: role, role, roles_extra });
    query.mockResolvedValue({ rows: [fila(1, 'admin'), fila(2, 'gestor'), fila(3, 'tutor_redactor'), fila(4, 'colaborador'), fila(5, 'soporte'), fila(6, 'colaborador', ['tutor_redactor'])] });
    expect((await destinatarios('4.0.0', 'gestion')).map((p) => p.id)).toEqual([1, 2, 3, 6]);
    // Una versión sin nada para los redactores no les escribe.
    expect((await destinatarios('3.1.36', 'gestion')).map((p) => p.id)).toEqual([1, 2]);
  });
});
