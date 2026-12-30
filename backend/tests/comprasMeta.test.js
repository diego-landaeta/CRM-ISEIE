import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { query } from '../src/shared/config/db.js';
import * as service from '../src/modules/compras-meta/compras-meta.service.js';
import { eventoDeCompra } from '../src/modules/compras-meta/compras-meta.evento.js';
import { enviarEvento } from '../src/modules/compras-meta/compras-meta.client.js';

/** Las compras a Meta, contra la base local y con un Meta SIMULADO: aquí no sale nada a la red. */
const M = `cmt${Date.now().toString(36)}`;
const sha = (v) => createHash('sha256').update(v).digest('hex');
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const HOY = '2026-12-30';
const TOKEN = 'token-inventado-para-la-prueba-wxyz';
let n = 0; let pid; let user;
let enviados; let respuesta;
const enviar = async (x) => { enviados.push(x); return respuesta; };
const vuelta = (hoy = HOY) => service.vuelta({ enviar, hoy, projectId: pid });

async function venta({ cobrada = '2026-12-28', total = 300, pagado = total, extra = '' } = {}) {
  n += 1;
  const lead = await uno('INSERT INTO leads (project_id, nombre, email, telefono) VALUES ($1, $2, $3, $4) RETURNING id', [pid, `${M} ${n}`, `Alumno.${n}.${M}@Prueba.test`, `+3460000${1000 + n}`]);
  await query('INSERT INTO lead_utms (lead_id, fbc) VALUES ($1, $2)', [lead.id, `fb.1.1.clic${n}`]);
  const c = await uno(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion) VALUES ($1, $2, 'Curso inventado', $3, $4, $5) RETURNING id`, [lead.id, pid, total, pagado, cobrada]);
  if (extra) await query(`UPDATE conversions SET ${extra} WHERE id = $1`, [c.id]);
  return { id: c.id, lead: lead.id };
}
const envio = (v) => uno('SELECT estado, detalle, intentos FROM compras_meta_envios WHERE evento_id = $1', [`venta-${v.id}`]);

beforeAll(async () => {
  user = (await uno("INSERT INTO users (nombre, email, password_hash, role) VALUES ('Inventado', $1, 'x', 'superadmin') RETURNING id", [`${M}@prueba.test`])).id;
});
beforeEach(async () => {
  n += 1;
  pid = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id', [`${M} ${n}`, `${M}-${n}`, `${M}-${n}`])).id;
  await service.guardar(pid, { pixel_id: '12345678901', token: TOKEN, privacidad_confirmada: true, activo: true }, user);
  await query("UPDATE compras_meta_ajustes SET desde = '2026-12-01' WHERE project_id = $1", [pid]);
  enviados = []; respuesta = { estado: 'aceptada', detalle: null };
});

describe('encender', () => {
  it('pide conexión y privacidad, y el token no sale nunca', async () => {
    const { id } = await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $1) RETURNING id', [`${M}-z${n}`]);
    await expect(service.guardar(id, { activo: true }, user)).rejects.toMatchObject({ code: 'FALTAN_DATOS' });
    await expect(service.guardar(id, { activo: true, pixel_id: '12345678901', token: TOKEN }, user)).rejects.toMatchObject({ code: 'FALTA_PRIVACIDAD' });
    const visto = JSON.stringify(await service.ver(pid));
    expect(visto).not.toContain(TOKEN);
    expect(visto).toContain('••••wxyz');
    expect((await uno('SELECT token_cifrado FROM compras_meta_ajustes WHERE project_id = $1', [pid])).token_cifrado).not.toContain(TOKEN);
  });
  it('apagado, no sale nada', async () => {
    await service.guardar(pid, { activo: false }, user);
    await venta();
    await vuelta();
    expect(enviados).toEqual([]);
  });
});

describe('qué sale', () => {
  it('la venta cobrada, una vez, con los datos cifrados y al píxel del campus', async () => {
    const v = await venta();
    await vuelta(); await vuelta();
    expect(enviados).toHaveLength(1);
    const { pixelId, evento } = enviados[0];
    expect(pixelId).toBe('12345678901');
    expect(evento).toMatchObject({ event_name: 'Purchase', event_id: `venta-${v.id}`, custom_data: { value: 300, currency: 'EUR' } });
    expect(evento.user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(evento)).not.toMatch(/prueba\.test|3460000/i);
    expect(evento.user_data.fbc).toMatch(/^fb\.1/);
    // Editarla después no la reenvía.
    await query('UPDATE conversions SET importe_total = 200 WHERE id = $1', [v.id]);
    await vuelta();
    expect(enviados).toHaveLength(1);
  });
  it('ni a medio cobrar, ni la de hoy, ni la anterior a encenderlo, ni una mensualidad, una baja o una devuelta', async () => {
    await venta({ pagado: 100 });
    await venta({ cobrada: HOY });
    await venta({ cobrada: '2026-11-20' });
    await venta({ extra: 'es_mensualidad = true' });
    await venta({ extra: "baja_fecha = '2026-12-29', baja_motivo = 'otro', baja_at = NOW()" });
    const d = await venta();
    await query("INSERT INTO conversion_refunds (conversion_id, importe, fecha) VALUES ($1, 300, '2026-12-29')", [d.id]);
    await vuelta();
    expect(enviados).toEqual([]);
  });
  it('un cobro apuntado tarde sale como fuera de plazo, sin enviarse', async () => {
    const v = await venta({ cobrada: '2026-12-10' });
    await vuelta();
    expect(enviados).toEqual([]);
    expect((await envio(v)).estado).toBe('fuera_de_plazo');
  });
});

describe('cuando falla', () => {
  it('si no contesta se reintenta sola; si la rechaza espera a «Reenviar»', async () => {
    const v = await venta();
    respuesta = { estado: 'sin_confirmar', detalle: 'Meta no ha contestado' };
    await vuelta();
    const antes = () => query("UPDATE compras_meta_envios SET intentada_at = NOW() - INTERVAL '1 hour' WHERE project_id = $1", [pid]);
    await antes();
    respuesta = { estado: 'error', detalle: 'Token caducado' };
    await vuelta(); await antes(); await vuelta();
    expect(await envio(v)).toMatchObject({ estado: 'error', detalle: 'Token caducado', intentos: 2 });
    respuesta = { estado: 'aceptada', detalle: null };
    expect(await service.reenviar(pid, { enviar, hoy: HOY })).toEqual({ aceptadas: 1, fallidas: 0 });
    expect(new Set(enviados.map((e) => e.evento.event_id)).size).toBe(1);
  });
  it('si se devuelve antes de reenviarla, ya no sale', async () => {
    const v = await venta();
    respuesta = { estado: 'error', detalle: 'x' };
    await vuelta();
    await query('UPDATE conversions SET importe_pagado = 0 WHERE id = $1', [v.id]);
    await query("UPDATE compras_meta_envios SET intentada_at = NULL WHERE project_id = $1", [pid]);
    await service.reenviar(pid, { enviar, hoy: HOY });
    expect(enviados).toHaveLength(1);
  });
  it('dos vueltas a la vez no la mandan dos veces', async () => {
    await venta();
    await Promise.all([vuelta(), vuelta(), vuelta()]);
    expect(enviados).toHaveLength(1);
  });
});

describe('el evento y el cliente', () => {
  it('normaliza antes de cifrar', () => {
    const e = eventoDeCompra({ evento_id: 'venta-1', cobrada_el: '2026-12-28', importe: '10.50', moneda: 'EUR', lead_id: 1, email: ' Ana@Prueba.TEST ', telefono: '+34 600 12 34 56' });
    expect(e.user_data.em).toEqual([sha('ana@prueba.test')]);
    expect(e.user_data.ph).toEqual([sha('34600123456')]);
    expect(e.custom_data.value).toBe(10.5);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('lee lo que contesta Meta y no deja el token en el error ni en la dirección', async () => {
    const pedir = async (status, cuerpo) => {
      const f = vi.fn(async () => ({ status, json: async () => cuerpo }));
      vi.stubGlobal('fetch', f);
      return { r: await enviarEvento({ pixelId: '1', token: TOKEN, evento: {}, codigoPrueba: 'TEST123' }), f };
    };
    const bien = await pedir(200, { events_received: 1 });
    expect(bien.r.estado).toBe('aceptada');
    expect(bien.f.mock.calls[0][0]).not.toContain(TOKEN);
    expect(JSON.parse(bien.f.mock.calls[0][1].body).test_event_code).toBe('TEST123');
    const mal = await pedir(400, { error: { message: `Malo ${TOKEN}` } });
    expect(mal.r).toEqual({ estado: 'error', detalle: 'Malo •••' });
    expect((await pedir(503, {})).r.estado).toBe('sin_confirmar');
  });
});
