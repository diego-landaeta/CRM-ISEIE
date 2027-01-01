import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { query } from '../src/shared/config/db.js';
import { asignarPorElApunte, yaHuboPerdida, fichaDeLaLlamada, llamadasPorGestora } from '../src/modules/zadarma/zadarma.model.js';
import { TIPOS } from '../src/modules/notifications/tipos.js';

/** Zadarma: de quién es la llamada que nadie marcó desde el CRM, y las perdidas (tarea 183). Contra la base local. */
const M = `zdap${Date.now().toString(36)}`;
const uno = async (sql, p) => (await query(sql, p)).rows[0];
let pid; let ana; let mar; let n = 0; const leads = [];

const persona = async (x) => (await uno("INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id", [`${M} ${x}`, `${x}@${M}.test`])).id;
async function lead() {
  const l = (await uno('INSERT INTO leads (project_id, nombre, responsable_id, telefono) VALUES ($1, $2, $3, $4) RETURNING id', [pid, `${M} ficha ${leads.length}`, ana, `6001${String(leads.length).padStart(5, '0')}`])).id;
  leads.push(l); return l;
}
const llamada = async (leadId, hace, { direccion = 'saliente', contestada = true, numero = '34600111222' } = {}) => (await uno(
  `INSERT INTO llamadas (project_id, lead_id, extension, numero, direccion, inicio, duracion_seg, contestada, estado, pbx_call_id)
   VALUES ($1, $2, '100', $3, $4, now() - make_interval(mins => $5), 60, $6, 'x', $7) RETURNING id`,
  [pid, leadId, numero, direccion, hace, contestada, `${M}-${n += 1}`])).id;
const apunte = async (leadId, quien, hace, tipo = 'llamada') => (await uno(
  'INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, created_at) VALUES ($1, $2, $3, $4, now() - make_interval(mins => $5)) RETURNING id',
  [leadId, tipo, 'Apunte inventado', quien, hace])).id;
const ver = (id) => uno('SELECT user_id, interaccion_id FROM llamadas WHERE id = $1', [id]);
const pasar = () => asignarPorElApunte({ projectIds: [pid] });

beforeAll(async () => {
  pid = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $1) RETURNING id', [M])).id;
  ana = await persona('ana'); mar = await persona('mar');
});
afterAll(async () => {
  await query('DELETE FROM llamadas WHERE project_id = $1', [pid]);
  for (const t of ['lead_interactions', 'lead_status_history', 'lead_steps']) await query(`DELETE FROM ${t} WHERE lead_id = ANY($1::int[])`, [leads]).catch(() => {});
  await query('DELETE FROM leads WHERE id = ANY($1::int[])', [leads]);
  await query('DELETE FROM users WHERE id = ANY($1::int[])', [[ana, mar]]);
  await query('DELETE FROM projects WHERE id = $1', [pid]);
});

describe('la llamada es de quien la apuntó en la ficha', () => {
  it('la asigna a quien la apuntó, no a la responsable, y no la cuenta dos veces', async () => {
    const l = await lead(); const ll = await llamada(l, 60); const i = await apunte(l, mar, 55);
    expect(await pasar()).toBe(1);
    expect(await ver(ll)).toEqual({ user_id: mar, interaccion_id: i });
    expect(await pasar()).toBe(0);
    const hoy = new Date(Date.now() + 864e5).toISOString().slice(0, 10); const ayer = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
    const r = await llamadasPorGestora({ projectIds: [pid], responsableId: null, desde: ayer, hasta: hoy });
    expect(r.find((x) => x.user_id === mar)).toMatchObject({ llamadas: 1, contestadas: 1 });
  });

  it('si la apuntaron dos personas, no decide', async () => {
    const l = await lead(); const ll = await llamada(l, 60); await apunte(l, ana, 58); await apunte(l, mar, 50);
    await pasar(); expect((await ver(ll)).user_id).toBeNull();
  });

  it('espera a que se cierre el plazo: si luego la apunta otra persona, no decide', async () => {
    const l = await lead(); const ll = await llamada(l, 8); await apunte(l, ana, 6);
    expect(await pasar()).toBe(0);
    await query("UPDATE llamadas SET inicio = inicio - interval '40 minutes' WHERE id = $1", [ll]);
    await query("UPDATE lead_interactions SET created_at = created_at - interval '40 minutes' WHERE lead_id = $1", [l]);
    await apunte(l, mar, 25);
    expect(await pasar()).toBe(0);
    expect((await ver(ll)).user_id).toBeNull();
  });

  it('un reintento con el plazo abierto retrasa al primero, y al cerrarse se asignan los dos', async () => {
    const l = await lead(); const a = await llamada(l, 38); const b = await llamada(l, 25); const i = await apunte(l, ana, 24);
    expect(await pasar()).toBe(0);
    await query("UPDATE llamadas SET inicio = inicio - interval '10 minutes' WHERE lead_id = $1", [l]);
    await query("UPDATE lead_interactions SET created_at = created_at - interval '10 minutes' WHERE lead_id = $1", [l]);
    expect(await pasar()).toBe(2);
    expect(await ver(a)).toEqual({ user_id: ana, interaccion_id: null });
    expect(await ver(b)).toEqual({ user_id: ana, interaccion_id: i });
  });

  it('no vale una nota, ni un apunte de horas después, ni el de otra ficha', async () => {
    const l = await lead(); const otra = await lead(); const ll = await llamada(l, 120);
    await apunte(l, ana, 118, 'nota'); await apunte(l, ana, 20); await apunte(otra, ana, 118);
    await pasar(); expect((await ver(ll)).user_id).toBeNull();
  });

  it('tres intentos y un solo apunte: las tres son suyas y el apunte se enlaza a una', async () => {
    const l = await lead(); const a = await llamada(l, 60); const b = await llamada(l, 58); const c = await llamada(l, 56); const i = await apunte(l, ana, 55);
    expect(await pasar()).toBe(3);
    const r = await Promise.all([a, b, c].map(ver));
    expect(r.every((x) => x.user_id === ana)).toBe(true);
    expect(r.map((x) => x.interaccion_id)).toEqual([null, null, i]);
  });

  it('las entrantes no se tocan', async () => {
    const l = await lead(); const ll = await llamada(l, 30, { direccion: 'entrante', contestada: false }); await apunte(l, ana, 28);
    await pasar(); expect((await ver(ll)).user_id).toBeNull();
  });
});

describe('llamadas perdidas', () => {
  it('el que insiste seguido es un solo aviso; otro día, otro', async () => {
    const l = await lead(); const o = { direccion: 'entrante', contestada: false, numero: '34611000111' };
    const vieja = await llamada(l, 600, o); const p1 = await llamada(l, 12, o); const p2 = await llamada(l, 11, o);
    expect(await yaHuboPerdida({ llamadaId: vieja, numero: o.numero })).toBe(false);
    expect(await yaHuboPerdida({ llamadaId: p1, numero: o.numero })).toBe(false);
    expect(await yaHuboPerdida({ llamadaId: p2, numero: o.numero })).toBe(true);
  });

  it('va a la responsable solo si sigue activa, y el aviso está en el catálogo', async () => {
    const l = await lead();
    expect((await fichaDeLaLlamada(l)).responsable_id).toBe(ana);
    await query('UPDATE users SET active = false WHERE id = $1', [ana]);
    expect((await fichaDeLaLlamada(l)).responsable_id).toBeNull();
    await query('UPDATE users SET active = true WHERE id = $1', [ana]);
    expect(TIPOS.llamada_perdida.etiqueta).toBe('Llamada perdida');
  });
});
