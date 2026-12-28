import { describe, it, expect } from 'vitest';

/**
 * «Mi campus» y el último acceso al curso (CRM#1053, comprobación del 16/12 con ICTESS).
 * Moodle da `lastcourseaccess = 0` al alumno que nunca ha entrado AL CURSO aunque sí haya
 * entrado al campus. El CRM caía entonces en `lastaccess` (el del sitio) y enseñaba una
 * fecha donde Moodle dice «Nunca». Solo si Moodle no manda el campo se usa el del sitio,
 * como ya hace el MCP (`mcp.moodle.js`).
 */
const { matriculadosDe } = await import('../src/shared/services/moodle.client.js');

const ALUMNO = [{ shortname: 'student' }];
const HACE_UN_MES = 1_763_600_000;
const AYER = 1_766_000_000;

function moodleQueDevuelve(usuarios) {
  return async () => new Response(JSON.stringify(usuarios), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const conexion = { url: 'https://campus-de-prueba.example.com', token: 'token-de-prueba' };

describe('#1053 · último acceso al curso', () => {
  it('nunca ha entrado al curso (lastcourseaccess = 0) aunque sí al campus: «Nunca», no la fecha del campus', async () => {
    const [u] = await matriculadosDe(conexion, 46, {
      fetchImpl: moodleQueDevuelve([{ id: 7, fullname: 'Alumno Inventado', roles: ALUMNO, lastcourseaccess: 0, lastaccess: HACE_UN_MES }]),
    });
    expect(u.ultimoAcceso).toBeNull();
  });

  it('ha entrado al curso: su fecha en el curso, no la del campus', async () => {
    const [u] = await matriculadosDe(conexion, 46, {
      fetchImpl: moodleQueDevuelve([{ id: 7, roles: ALUMNO, lastcourseaccess: HACE_UN_MES, lastaccess: AYER }]),
    });
    expect(u.ultimoAcceso).toEqual(new Date(HACE_UN_MES * 1000));
  });

  it('Moodle no manda el campo del curso: se usa el del campus, como antes', async () => {
    const [u] = await matriculadosDe(conexion, 46, {
      fetchImpl: moodleQueDevuelve([{ id: 7, roles: ALUMNO, lastaccess: AYER }]),
    });
    expect(u.ultimoAcceso).toEqual(new Date(AYER * 1000));
  });

  it('ni curso ni campus: «Nunca»', async () => {
    const [u] = await matriculadosDe(conexion, 46, {
      fetchImpl: moodleQueDevuelve([{ id: 7, roles: ALUMNO, lastcourseaccess: 0, lastaccess: 0 }]),
    });
    expect(u.ultimoAcceso).toBeNull();
  });
});
