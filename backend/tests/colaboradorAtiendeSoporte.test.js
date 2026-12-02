import { describe, it, expect, vi, beforeAll } from 'vitest';
import jwt from 'jsonwebtoken';

/**
 * Diego, 01/12/2026: Ángel (CEDIA) es colaborador en ISEIE y tiene «Atender tickets
 * de Soporte» (`soporte.gestionar`), pero el corte del colaborador le cerraba
 * /api/soporte y el permiso no le servía. Ahora un rol cerrado con ese permiso
 * pasa; sin él, de Soporte solo pide acceso, como fijó CRM#820.
 */
const CON_PERMISO = 61;
vi.mock('../src/shared/middleware/sesionViva.js', () => ({ comprobarSesion: () => false, sesionVigente: async () => true }));
vi.mock('../src/shared/middleware/permissions.js', () => ({
  tienePermiso: async (req, ...claves) => req.user?.userId === CON_PERMISO && claves.includes('soporte.gestionar'),
}));

const { verifyToken } = await import('../src/shared/middleware/auth.js');

beforeAll(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-prueba'; });

async function pasa(userId, role, url) {
  const token = jwt.sign({ userId, role, roles_extra: [] }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const req = { headers: { authorization: `Bearer ${token}` }, originalUrl: url };
  let error;
  await verifyToken(req, {}, (e) => { error = e; });
  return error ? error.statusCode : 'pasa';
}

describe('el permiso «Atender tickets de Soporte» abre Soporte a un rol cerrado', () => {
  it('colaborador CON el permiso: entra en los tickets', async () => {
    expect(await pasa(CON_PERMISO, 'colaborador', '/api/soporte')).toBe('pasa');
    expect(await pasa(CON_PERMISO, 'colaborador', '/api/soporte/12/estado')).toBe('pasa');
  });

  it('colaborador SIN el permiso: como hasta hoy, solo pedir acceso', async () => {
    expect(await pasa(99, 'colaborador', '/api/soporte')).toBe(403);
    expect(await pasa(99, 'colaborador', '/api/soporte/12')).toBe(403);
    expect(await pasa(99, 'colaborador', '/api/soporte/accesos')).toBe('pasa');
  });

  it('el permiso solo abre Soporte: el resto sigue cerrado', async () => {
    expect(await pasa(CON_PERMISO, 'colaborador', '/api/leads')).toBe(403);
    expect(await pasa(CON_PERMISO, 'colaborador', '/api/conversions/5')).toBe(403);
    expect(await pasa(CON_PERMISO, 'colaborador', '/api/soportes-falsos')).toBe(403);
  });
});
