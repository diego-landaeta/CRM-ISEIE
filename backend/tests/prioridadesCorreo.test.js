import { describe, it, expect, vi, beforeEach } from 'vitest';

const enviados = []; const consultas = [];
let gestoras = []; let jefes = [];
vi.mock('../src/shared/config/db.js', () => ({
  query: vi.fn(async (sql, params) => { consultas.push({ sql, params }); return { rows: sql.includes('JOIN lead_prioridad_ia') ? gestoras : jefes }; }),
  getClient: vi.fn(),
}));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn(async (a) => { enviados.push(a); return { sent: true }; }) }));
const arma = vi.fn(async (p) => ({ asunto: `De ${p.nombre}`, html: '<p>x</p>' }));
vi.mock('../src/jobs/correosDelEquipo.js', async (original) => ({ ...(await original()), correoPrioridadesGestora: (...a) => arma(...a), correoPrioridadesDireccion: (...a) => arma(...a) }));

const { vuelta, _olvidar, antesDeLasOchoDeVenezuela } = await import('../src/jobs/prioridadesCorreoScheduler.js');
const { bloquePropio, filasPorGestora, listaDePrioridades } = await vi.importActual('../src/jobs/correosDelEquipo.js');

const f = (n, nivel, x = {}) => ({ lead_id: n, lead_nombre: `Persona ${n}`, responsable_id: 1, gestora: 'Laura', proyecto: 'Campus', ia_nivel: nivel, ia_motivo: `Motivo ${n}`, ia_que_hacer: null, ...x });
// La hora del servidor es la local del proceso: se fija aquí para no depender de la máquina.
const a = (utc, local) => { const d = new Date(utc); d.getHours = () => local; return d; };
beforeEach(() => { enviados.length = 0; consultas.length = 0; arma.mockClear(); _olvidar(); gestoras = [{ id: 1, nombre: 'Laura', email: 'laura@ejemplo.com' }]; jefes = [{ id: 9, nombre: 'Jefa', email: 'jefa@ejemplo.com' }]; });

describe('cuándo sale', () => {
  it('antes de las 8:00 de Venezuela, nunca después', async () => {
    expect(antesDeLasOchoDeVenezuela(new Date('2026-12-30T11:59:00Z'))).toBe(true);
    expect(antesDeLasOchoDeVenezuela(new Date('2026-12-30T12:00:00Z'))).toBe(false);
    expect(await vuelta(a('2026-12-30T12:05:00Z', 12))).toBeNull();
    expect(enviados).toHaveLength(0);
  });
  it('primero las gestoras; dirección, más tarde', async () => {
    expect(await vuelta(a('2026-12-30T06:50:00Z', 6))).toBeNull();
    expect(await vuelta(a('2026-12-30T07:10:00Z', 7))).toEqual({ gestoras: 1, direccion: 0 });
    expect(await vuelta(a('2026-12-30T11:10:00Z', 11))).toEqual({ gestoras: 0, direccion: 1 });
    // Quien ya lo tiene no se vuelve a calcular en la vuelta siguiente.
    expect(arma).toHaveBeenCalledTimes(2);
  });
  it('la clave lleva el día y la persona, y espera a que Claude termine', async () => {
    await vuelta(a('2026-12-30T07:10:00Z', 7));
    expect(enviados[0].clave).toBe('prioridades_de_hoy-gestora-1-2026-12-30');
    expect(consultas[0].sql).toMatch(/avisos_apagados/);
    expect(consultas[0].sql).toMatch(/max\(pi\.updated_at\) < NOW\(\)/);
  });
  it('que falle uno no deja sin correo al resto; sin contenido no se manda', async () => {
    gestoras = [1, 2, 3].map((id) => ({ id, nombre: `G${id}`, email: `g${id}@ejemplo.com` }));
    arma.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(null);
    expect(await vuelta(a('2026-12-30T07:10:00Z', 7))).toEqual({ gestoras: 1, direccion: 0 });
    expect(enviados[0].to).toBe('g3@ejemplo.com');
  });
});

describe('qué dice', () => {
  it('altas y medias con su motivo; las bajas, solo cuántas', () => {
    const h = bloquePropio([f(1, 'alta', { ia_que_hacer: 'Llamar' }), f(2, 'media'), f(3, 'baja'), f(4, 'baja')]);
    expect(h).toContain('Prioridad alta (1)'); expect(h).toContain('Llamar'); expect(h).toContain('Motivo 2');
    expect(h).toContain('2 más pueden esperar'); expect(h).not.toContain('Persona 3');
  });
  it('con muchas, corta en diez y lo dice', () => {
    const h = bloquePropio(Array.from({ length: 13 }, (_, i) => f(i + 1, 'alta')));
    expect(h).toContain('Y 3 más en la cola'); expect(h).not.toContain('Persona 11<');
  });
  it('el texto de la IA y los nombres van escapados', () => {
    expect(listaDePrioridades([f(1, 'alta', { lead_nombre: '<b>x</b>', ia_motivo: '<script>' })])).not.toMatch(/<script>|<b>x/);
  });
  it('dirección: una fila por gestora, primero la que más altas tiene', () => {
    const g = filasPorGestora([f(1, 'media'), f(2, 'alta', { responsable_id: 2, gestora: 'Nora' }), f(3, 'baja', { responsable_id: 2, gestora: 'Nora' })]);
    expect(g.map((x) => [x.gestora, x.alta, x.media, x.baja, x.primero.lead_id])).toEqual([['Nora', 1, 0, 1, 2], ['Laura', 0, 1, 0, 1]]);
  });
});
