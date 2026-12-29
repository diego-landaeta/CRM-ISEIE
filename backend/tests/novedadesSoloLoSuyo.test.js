import { describe, it, expect, vi, beforeEach } from 'vitest';

/** Cada persona recibe y ve solo lo de sus roles, y a quien no le toca nada no se le escribe (Diego, 23/12/2026). */
const query = vi.fn(); const sendEmail = vi.fn(); const notifyUsers = vi.fn();
vi.mock('../src/shared/config/db.js', () => ({ query, default: { query } }));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail }));
vi.mock('../src/modules/notifications/notifications.service.js', () => ({ notifyUsers }));
const { listar, enviar } = await import('../src/modules/novedades/novedades.service.js');

const EQUIPO = [
  { id: 1, nombre: 'A', email: 'a@x.test', role: 'superadmin', roles_extra: [] },
  { id: 2, nombre: 'B', email: 'b@x.test', role: 'admin', roles_extra: [] },
  { id: 3, nombre: 'C', email: 'c@x.test', role: 'gestor', roles_extra: [] },
  { id: 4, nombre: 'D', email: 'd@x.test', role: 'tutor_redactor', roles_extra: [] },
];
beforeEach(() => {
  vi.clearAllMocks();
  sendEmail.mockResolvedValue({ sent: true });
  query.mockImplementation(async (sql) => (/FROM users/.test(sql) ? { rows: EQUIPO } : { rows: [{ id: 9 }] }));
});

describe('novedades de la 3.1.28 por rol', () => {
  it('correo, PDF y campana: cada uno lo suyo; a quien no le toca nada, nada', async () => {
    const r = await enviar('3.1.28', { alcance: 'equipo', userId: 1 });
    expect(r).toMatchObject({ personas: 3, correos: 3, fallos: [] });
    const de = (e) => sendEmail.mock.calls.map(([x]) => x).find((x) => x.to.email === e);
    expect(de('d@x.test')).toBeUndefined();
    expect(de('c@x.test').htmlContent).toContain('Teléfono');
    expect(de('c@x.test').htmlContent).not.toMatch(/saldo bajo|Monitask|0 arreglos/);
    expect(de('b@x.test').htmlContent).toMatch(/saldo bajo/);
    const avisos = notifyUsers.mock.calls.map(([x]) => x);
    expect(avisos.flatMap((x) => x.targetUserIds).sort()).toEqual([1, 2, 3]);
    expect(avisos.find((x) => x.targetUserIds.includes(3)).message).toMatch(/^3 novedades\. /);
    expect(avisos.find((x) => x.targetUserIds.includes(2)).message).toMatch(/^7 novedades\. /);
  });
  it('la pantalla: la gestora no ve lo de administración', () => {
    const titulos = (r) => listar(r).versiones.find((v) => v.version === '3.1.28')?.grupos.flatMap((g) => g.items).length;
    expect(titulos(['gestor'])).toBe(3);
    expect(titulos(['admin'])).toBe(7);
    expect(titulos(['tutor_redactor'])).toBeUndefined();
    expect(listar(['tutor_redactor']).versiones.length).toBeGreaterThan(0);
  });
});
