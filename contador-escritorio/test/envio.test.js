import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Api, ErrorCrm, urlDelCrm } from '../src/api.js';
import { Cola } from '../src/cola.js';
import { sincronizar } from '../src/sincronizar.js';
import { crearInactividad } from '../src/inactividad.js';

const nueva = () => new Cola(fs.mkdtempSync(path.join(os.tmpdir(), 'contador-')));
const tramo = (id, hora = '08') => ({ id, inicio: `2026-05-01T${hora}:00:00.000Z`, fin: `2026-05-01T${hora}:10:00.000Z`, abierto: false });
const captura = { id: 'c1', tramo_id: 't1', momento: '2026-05-01T08:01:00.000Z', segundos: 60, actividad: 80, programa: '' };

/** Un CRM de mentira: `responde(url)` dice el estado de cada petición. */
function crm(responde = () => 200) {
  const pedidas = [];
  const fetchImpl = async (url, opciones) => {
    pedidas.push({ url, ...opciones });
    const estado = responde(url);
    if (estado === null) throw new Error('sin red');
    return { ok: estado < 300, status: estado, json: async () => ({ data: { hoy: 600 }, error: `error ${estado}` }) };
  };
  return { api: new Api({ url: 'https://crm.ejemplo.test/api/', clave: 'hor_x', fetchImpl }), pedidas };
}

test('sube primero los tramos y luego las capturas, y vacía la cola', async () => {
  const cola = nueva();
  cola.ponerCaptura(captura, Buffer.from('imagen'));
  cola.ponerTramo(tramo('t2', '09'));
  cola.ponerTramo(tramo('t1'));
  const { api, pedidas } = crm();
  const r = await sincronizar(cola, api);
  assert.deepEqual([r.subidos, r.hoy, cola.pendientes()], [3, 600, 0]);
  assert.deepEqual(pedidas.map((p) => new URL(p.url).pathname), [
    '/api/horas/contador/tramo', '/api/horas/contador/tramo', '/api/horas/contador/captura/c1',
  ]);
  assert.equal(pedidas[2].headers['Content-Type'], 'image/webp');
  assert.equal(pedidas[0].headers.Authorization, 'Bearer hor_x');
  assert.match(pedidas[2].url, /tramo_id=t1&momento=/);
});

test('sin red, con 500 o con el módulo apagado no se pierde nada y se reintenta', async () => {
  for (const estado of [null, 500, 429, 404]) {
    const cola = nueva();
    cola.ponerTramo(tramo('t1'));
    const r = await sincronizar(cola, crm(() => estado).api);
    assert.equal(r.parado.que, 'reintentar');
    assert.equal(cola.pendientes(), 1);
    await sincronizar(cola, crm().api);
    assert.equal(cola.pendientes(), 0);
  }
});

test('con 401 o 403 hay que volver a entrar y lo pendiente se conserva', async () => {
  for (const estado of [401, 403]) {
    const cola = nueva();
    cola.ponerTramo(tramo('t1'));
    assert.equal((await sincronizar(cola, crm(() => estado).api)).parado.que, 'entrar');
    assert.equal(cola.pendientes(), 1);
  }
  assert.equal(new ErrorCrm('x', { estado: 403, codigo: 'FALTA_AVISO' }).que, 'aviso');
});

test('lo rechazado (409, 422) se aparta sin su imagen y sigue con lo demás', async () => {
  const cola = nueva();
  cola.ponerTramo(tramo('t1'));
  cola.ponerTramo(tramo('t2', '09'));
  cola.ponerCaptura(captura, Buffer.from('imagen'));
  let n = 0;
  const r = await sincronizar(cola, crm(() => [409, 200, 422][n++]).api);
  assert.deepEqual([r.apartados, r.subidos, cola.pendientes()], [2, 1, 0]);
  assert.equal(cola.lista('apartados').length, 2);
  assert.equal(cola.imagen('c1').length, 0);
});

test('si el tramo se alarga mientras sube, se vuelve a subir', async () => {
  const cola = nueva();
  cola.ponerTramo({ ...tramo('t1'), abierto: true });
  const api = { tramo: async () => { cola.ponerTramo(tramo('t1')); return {}; } };
  await sincronizar(cola, api);
  assert.equal(cola.lista('tramos')[0].abierto, false);
});

test('la contraseña solo va a los CRM de la lista', () => {
  assert.ok(urlDelCrm('iseie').startsWith('https://'));
  assert.throws(() => urlDelCrm('otro'));
});

test('inactividad: Electron en Windows y X11; en Wayland, por el escritorio', async () => {
  const powerMonitor = { getSystemIdleTime: () => 3 };
  const win = await crearInactividad({ powerMonitor, plataforma: 'win32', env: {} });
  assert.equal(await win.medir(), 3);
  const wayland = { plataforma: 'linux', env: { XDG_SESSION_TYPE: 'wayland' }, powerMonitor };
  const gnome = await crearInactividad({ ...wayland, preguntar: async () => 42 });
  assert.deepEqual([await gnome.medir(), gnome.fiable], [42, true]);
  const otro = await crearInactividad({ ...wayland, preguntar: async () => { throw new Error('no'); } });
  assert.equal(otro.fiable, false);
});
