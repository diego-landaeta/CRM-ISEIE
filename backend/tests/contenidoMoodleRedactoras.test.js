import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';

/**
 * Subir al campus (Diego, 11/12): las tutoras redactoras suben desde el CRM archivos, vídeos,
 * enlaces, páginas, tareas, H5P y SCORM a los módulos de un curso de Moodle (plugin local_crm
 * 1.19.0). Sin base y con Moodle simulado. La función del plugin se probó aparte en un Moodle
 * 4.5 de verdad (Campus-Moodle, local_crm/pruebas/contenido-crear.php).
 *
 *   npx vitest run tests/contenidoMoodleRedactoras.test.js
 */

const { motivoDeArchivoMalo, enlaceValido, marcaDeEntrega, topeMb } = await import('../src/modules/moodle/moodle.contenido.js');
const { subirAlBorrador, errorDeSubida, crearContenidoEnMoodle, MoodleError, TIPOS_DE_CONTENIDO } = await import('../src/shared/services/moodle.client.js');
const { rutaDeRolCerrado } = await import('../src/shared/utils/roles.js');
const { POR_CLAVE } = await import('../src/modules/permissions/catalogo.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contenido-'));
const ruta = path.join(dir, 'apuntes.pdf');
fs.writeFileSync(ruta, '%PDF-1.4 prueba');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const conexion = { url: 'https://campus.example.com/', token: 'token-de-prueba' };
const respuesta = (cuerpo, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => cuerpo });

describe('qué archivo vale para cada cosa', () => {
  it('archivo: cualquiera con extensión, salvo lo que el servidor podría ejecutar', () => {
    expect(motivoDeArchivoMalo('archivo', 'Guía módulo 1.pdf')).toBeNull();
    expect(motivoDeArchivoMalo('archivo', 'presentacion.pptx')).toBeNull();
    expect(motivoDeArchivoMalo('archivo', 'sin-extension')).toMatch(/extensión/);
    expect(motivoDeArchivoMalo('archivo', 'shell.php')).toMatch(/\.php/);
    expect(motivoDeArchivoMalo('archivo', 'foto.php.jpg')).toMatch(/No se suben/);
    expect(motivoDeArchivoMalo('archivo', 'instalar.exe')).toMatch(/\.exe/);
  });

  it('vídeo, H5P y SCORM: solo los suyos', () => {
    expect(motivoDeArchivoMalo('video', 'clase.MP4')).toBeNull();
    expect(motivoDeArchivoMalo('video', 'clase.pdf')).toMatch(/vídeo/);
    expect(motivoDeArchivoMalo('h5p', 'interactivo.h5p')).toBeNull();
    expect(motivoDeArchivoMalo('h5p', 'interactivo.zip')).toMatch(/\.h5p/);
    expect(motivoDeArchivoMalo('scorm', 'paquete.zip')).toBeNull();
    expect(motivoDeArchivoMalo('scorm', 'paquete.h5p')).toMatch(/\.zip/);
  });

  it('enlaces: solo http(s) y sin usuario ni contraseña', () => {
    expect(enlaceValido('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(enlaceValido('http://example.com/a')).toBe(true);
    expect(enlaceValido('javascript:alert(1)')).toBe(false);
    expect(enlaceValido('ftp://example.com')).toBe(false);
    expect(enlaceValido('https://user:clave@example.com')).toBe(false);
    expect(enlaceValido('no es una dirección')).toBe(false);
  });

  it('el tope sale del .env y tiene un máximo', () => {
    expect(topeMb({})).toBe(500);
    expect(topeMb({ CONTENIDO_MOODLE_MAX_MB: '200' })).toBe(200);
    expect(topeMb({ CONTENIDO_MOODLE_MAX_MB: 'mucho' })).toBe(500);
    expect(topeMb({ CONTENIDO_MOODLE_MAX_MB: '99999' })).toBe(4096);
  });
});

describe('fecha de entrega de la tarea', () => {
  it('vacía = sin fecha', () => { expect(marcaDeEntrega('')).toBe(0); });
  it('con su zona (como la manda la pantalla)', () => {
    expect(marcaDeEntrega('2026-12-20T17:00:00.000Z')).toBe(Date.UTC(2026, 11, 20, 17) / 1000);
    expect(marcaDeEntrega('2026-12-20T13:00:00-04:00')).toBe(Date.UTC(2026, 11, 20, 17) / 1000);
  });
  it('un día solo: a las 23:59 de ese día', () => {
    expect(marcaDeEntrega('2026-12-20')).toBe(Date.UTC(2026, 11, 20, 23, 59) / 1000);
  });
  it('una fecha que no es fecha: error claro', () => {
    expect(() => marcaDeEntrega('mañana')).toThrow(/fecha de entrega/);
  });
});

describe('subir el archivo al borrador del campus', () => {
  it('manda token, área «draft» y el archivo a webservice/upload.php, y devuelve el itemid', async () => {
    let llamada;
    const r = await subirAlBorrador(conexion, { ruta, nombre: 'Apuntes.pdf', tipo: 'application/pdf' }, {
      fetchImpl: async (url, opts) => { llamada = { url, opts }; return respuesta([{ itemid: 4242, filename: 'Apuntes.pdf' }]); },
    });
    expect(r).toEqual({ itemid: 4242, nombre: 'Apuntes.pdf' });
    expect(llamada.url).toBe('https://campus.example.com/webservice/upload.php');
    expect(llamada.opts.redirect).toBe('error');
    expect(llamada.opts.body.get('token')).toBe('token-de-prueba');
    expect(llamada.opts.body.get('filearea')).toBe('draft');
    expect(llamada.opts.body.get('file_1').name).toBe('Apuntes.pdf');
  });

  it('el campus rechaza: se dice por qué, en castellano', async () => {
    const fallo = (cuerpo, status) => subirAlBorrador(conexion, { ruta, nombre: 'a.pdf' }, { fetchImpl: async () => respuesta(cuerpo, status) });
    await expect(fallo({ error: 'Invalid token', errorcode: 'invalidtoken' })).rejects.toMatchObject({ codigo: 'TOKEN' });
    await expect(fallo({ error: 'No permission', errorcode: 'nopermissions' })).rejects.toMatchObject({ codigo: 'SUBIDA_APAGADA' });
    await expect(fallo({}, 413)).rejects.toMatchObject({ codigo: 'MUY_GRANDE' });
    await expect(fallo({}, 500)).rejects.toMatchObject({ codigo: 'HTTP' });
    await expect(fallo([])).rejects.toMatchObject({ codigo: 'SIN_ARCHIVO' });
  });

  it('sin red: SIN_RED, nunca un error suelto', async () => {
    await expect(subirAlBorrador(conexion, { ruta, nombre: 'a.pdf' }, { fetchImpl: async () => { throw new Error('ECONNRESET'); } }))
      .rejects.toMatchObject({ codigo: 'SIN_RED' });
  });

  it('errorDeSubida: un archivo grande se dice como grande', () => {
    expect(errorDeSubida({ error: 'File exceeds the maxbytes limit', errorcode: 'maxbytes' }).codigo).toBe('MUY_GRANDE');
    expect(errorDeSubida({ error: 'Algo raro' }).message).toBe('El campus ha dicho: Algo raro.');
  });
});

describe('crear la actividad en el módulo', () => {
  const llamarCon = (cuerpo) => {
    const vistas = [];
    const fetchImpl = async (_url, opts) => { vistas.push(new URLSearchParams(opts.body)); return respuesta(cuerpo); };
    return { vistas, fetchImpl };
  };

  it('manda lo que pide local_crm_contenido_crear y devuelve dónde ha quedado', async () => {
    const { vistas, fetchImpl } = llamarCon({ cmid: 77, instancia: 5, modulo: 'assign', nombre: 'Caso práctico', visible: false, url: 'https://campus.example.com/mod/assign/view.php?id=77' });
    const r = await crearContenidoEnMoodle(conexion, { cursoId: 12, seccion: 3, tipo: 'tarea', nombre: 'Caso práctico', descripcion: '<p>Entrega</p>', fechaEntrega: 1800000000 }, { fetchImpl });
    expect(r).toEqual({ cmid: 77, instancia: 5, modulo: 'assign', nombre: 'Caso práctico', visible: false, url: 'https://campus.example.com/mod/assign/view.php?id=77' });
    const p = vistas[0];
    expect(p.get('wsfunction')).toBe('local_crm_contenido_crear');
    expect(Object.fromEntries([...p].filter(([k]) => !['wstoken', 'wsfunction', 'moodlewsrestformat'].includes(k)))).toEqual({
      cursoid: '12', seccion: '3', tipo: 'tarea', nombre: 'Caso práctico', descripcion: '<p>Entrega</p>', visible: '0',
      archivo: '0', url: '', texto: '', fechaentrega: '1800000000',
    });
  });

  it('nunca se repite tras un fallo del campus (podría quedar creada dos veces)', async () => {
    let veces = 0;
    const fetchImpl = async () => { veces++; return respuesta({}, 503); };
    await expect(crearContenidoEnMoodle(conexion, { cursoId: 1, seccion: 1, tipo: 'enlace', nombre: 'x', url: 'https://a.b' }, { fetchImpl, esperarImpl: async () => {} }))
      .rejects.toBeInstanceOf(MoodleError);
    expect(veces).toBe(1);
  });

  it('el ajuste apagado en el campus, o un plugin antiguo: qué hay que hacer', async () => {
    const { fetchImpl } = llamarCon({ exception: 'moodle_exception', errorcode: 'contenido_apagado', message: 'off' });
    await expect(crearContenidoEnMoodle(conexion, { cursoId: 1, seccion: 1, tipo: 'enlace', nombre: 'x', url: 'https://a.b' }, { fetchImpl }))
      .rejects.toMatchObject({ codigo: 'SUBIDA_APAGADA' });
    const antiguo = llamarCon({ exception: 'dml_missing_record_exception', errorcode: 'invalidrecord', message: 'Can not find data record in database table external_functions.' });
    await expect(crearContenidoEnMoodle(conexion, { cursoId: 1, seccion: 1, tipo: 'enlace', nombre: 'x', url: 'https://a.b' }, { fetchImpl: antiguo.fetchImpl }))
      .rejects.toMatchObject({ codigo: 'PLUGIN_ANTIGUO' });
  });

  it('los mismos tipos que el plugin', () => {
    expect(TIPOS_DE_CONTENIDO).toEqual({ archivo: 'resource', video: 'resource', enlace: 'url', pagina: 'page', tarea: 'assign', h5p: 'h5pactivity', scorm: 'scorm' });
  });
});

describe('la tutora redactora entra a subir, y a nada más de Moodle', () => {
  const redactora = { role: 'tutor_redactor', roles_extra: [] };
  it('sus rutas de subir, sí', () => {
    expect(rutaDeRolCerrado(redactora, '/api/moodle/contenido/campus')).toBe(true);
    expect(rutaDeRolCerrado(redactora, '/api/moodle/contenido/cursos/12/secciones/3?proyecto_id=2')).toBe(true);
  });
  it('el panel de Moodle y conectar un campus, no', () => {
    expect(rutaDeRolCerrado(redactora, '/api/moodle/cursos')).toBe(false);
    expect(rutaDeRolCerrado(redactora, '/api/moodle/campus/2/conexion')).toBe(false);
    expect(rutaDeRolCerrado(redactora, '/api/moodle/contenidos')).toBe(false);
  });
  it('el tutor normal no la tiene (no hace cursos)', () => {
    expect(rutaDeRolCerrado({ role: 'tutor', roles_extra: [] }, '/api/moodle/contenido/campus')).toBe(false);
  });
  it('el permiso está en el catálogo para la redactora, admin y soporte', () => {
    expect(POR_CLAVE['moodle.subir_contenido']?.roles).toEqual(['admin', 'soporte', 'tutor_redactor']);
  });
});
