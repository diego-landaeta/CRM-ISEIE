import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Cola } from '../src/cola.js';
import { Motor } from '../src/motor.js';

const WEBP = Buffer.from('RIFF0000WEBPprueba');

/** Un reloj y un teclado de mentira: `pasa` avanza segundo a segundo. */
function mundo(carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'contador-'))) {
  const m = { t: Date.parse('2026-05-01T08:00:00Z'), quieto: 0, avisos: [], fotos: [], carpeta };
  m.cola = new Cola(carpeta);
  m.abrir = () => new Motor({
    cola: m.cola, ahora: () => m.t, inactivo: async () => m.quieto, azar: () => 0.5,
    capturar: async (modo) => { m.fotos.push(modo); return WEBP; }, avisar: (q) => m.avisos.push(q),
  });
  m.motor = m.abrir();
  m.pasa = async (s, activo = true) => {
    for (let i = 0; i < s; i += 1) {
      m.t += 1000;
      m.quieto = activo ? 0 : m.quieto + 1;
      await m.motor.latido();
    }
  };
  return m;
}
const segundos = (t) => (Date.parse(t.fin) - Date.parse(t.inicio)) / 1000;

test('parado no registra nada', async () => {
  const m = mundo();
  await m.pasa(600);
  assert.equal(m.cola.pendientes(), 0);
  assert.equal(m.fotos.length, 0);
});

test('una captura por minuto, con su actividad, y el tramo al parar', async () => {
  const m = mundo();
  m.motor.iniciar({ tareaId: 7 });
  await m.pasa(150);
  m.motor.parar();
  const [t] = m.cola.lista('tramos');
  assert.deepEqual([segundos(t), t.tarea_id, t.abierto], [150, 7, false]);
  const capturas = m.cola.lista('capturas');
  assert.deepEqual(capturas.map((c) => [c.segundos, c.actividad, c.tramo_id === t.id]), [[60, 100, true], [60, 100, true], [30, 100, true]]);
  assert.equal(m.fotos.length, 3);
  assert.deepEqual(m.cola.imagen(capturas[0].id), WEBP);
});

test('sin capturas solo se mide la actividad; borrosas se piden borrosas', async () => {
  const m = mundo();
  m.motor.ajustes = { capturas: 'sin', cada_min: 1, pausa_min: 5 };
  m.motor.iniciar();
  await m.pasa(30);
  await m.pasa(30, false);
  assert.equal(m.fotos.length, 0);
  assert.equal(m.cola.lista('capturas')[0].actividad, 50);
  m.motor.ajustes = { capturas: 'borrosas', cada_min: 1, pausa_min: 5 };
  m.motor.iniciar();
  await m.pasa(40);
  assert.deepEqual(m.fotos, ['borrosas']);
});

test('a los 5 minutos sin actividad se para y ese rato no cuenta', async () => {
  const m = mundo();
  m.motor.iniciar();
  await m.pasa(120);
  await m.pasa(400, false);
  assert.equal(m.motor.grabando, false);
  assert.deepEqual(m.avisos.filter((a) => a !== 'enviar'), ['inactivo']);
  const [t] = m.cola.lista('tramos');
  assert.equal(segundos(t), 120);
  assert.ok(m.cola.lista('capturas').every((c) => c.momento <= t.fin), 'no quedan capturas del rato parado');
});

test('si el equipo se suspende, el rato dormido no cuenta', async () => {
  const m = mundo();
  m.motor.iniciar();
  await m.pasa(100);
  m.t += 3600_000;
  await m.motor.latido();
  assert.equal(segundos(m.cola.lista('tramos')[0]), 100);
  assert.ok(m.avisos.includes('suspendido'));
});

test('cierre brusco: al volver a abrir, el tramo se cierra donde iba', async () => {
  const m = mundo();
  m.motor.iniciar();
  await m.pasa(45);
  m.t += 3600_000;
  m.abrir();
  const [t] = m.cola.lista('tramos');
  assert.deepEqual([segundos(t), t.abierto, m.cola.actual()], [40, false, null]);
});

test('cada minuto deja el tramo abierto para subirlo', async () => {
  const m = mundo();
  m.motor.iniciar();
  await m.pasa(61);
  assert.equal(m.cola.lista('tramos')[0].abierto, true);
  assert.ok(m.avisos.includes('enviar'));
});

test('sin tocar nada desde el principio, lo ya enviado se cierra en un segundo', async () => {
  const m = mundo();
  m.motor.iniciar();
  await m.pasa(400, false);
  const [t] = m.cola.lista('tramos');
  assert.deepEqual([segundos(t), t.abierto], [1, false]);
});

test('la captura nunca se hace en los últimos segundos del minuto', async () => {
  const m = mundo();
  m.motor.azar = () => 0.999;
  m.motor.iniciar();
  await m.pasa(56);
  assert.equal(m.fotos.length, 1);
});
