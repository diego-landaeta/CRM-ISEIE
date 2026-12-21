import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Cambiar prospectos desde Claude (CRM-ISEIE#1238 / CRM#1622).
 *
 * El MCP sigue siendo de solo lectura para quien no tiene el permiso
 * `mcp.escribir_prospectos`. Con él aparecen cuatro herramientas que pasan por
 * las mismas funciones que la pantalla, y nunca se salen de sus campus ni de su
 * alcance. Aquí la base y los servicios van simulados: lo que se prueba son las
 * puertas.
 */

const LEADS = {
  10: { id: 10, project_id: 1, responsable_id: 7, nombre: 'Prueba A', producto_interes_id: null },
  11: { id: 11, project_id: 1, responsable_id: 7, nombre: 'Prueba A bis', producto_interes_id: null },
  12: { id: 12, project_id: 2, responsable_id: 7, nombre: 'Otro campus', producto_interes_id: null },
  13: { id: 13, project_id: 1, responsable_id: 8, nombre: 'De otra gestora', producto_interes_id: null },
};
const PRODUCTOS = { 100: { id: 100, nombre: 'Máster de prueba', project_id: 1 }, 200: { id: 200, nombre: 'De otro campus', project_id: 2 } };
let pasoPendiente = null;
let permisos = {};
const llamadas = [];

vi.mock('../src/shared/config/db.js', () => ({
  query: async (sql, params = []) => {
    if (/FROM leads WHERE id = \$1/.test(sql)) return { rows: LEADS[params[0]] ? [LEADS[params[0]]] : [] };
    if (/FROM products WHERE id = \$1 AND project_id = \$2/.test(sql)) {
      const p = PRODUCTOS[params[0]];
      return { rows: p && p.project_id === params[1] ? [p] : [] };
    }
    if (/FROM lead_steps/.test(sql)) return { rows: pasoPendiente ? [pasoPendiente] : [] };
    if (/FROM user_projects/.test(sql)) return { rows: [7, 8].includes(params[0]) && params[1] === 1 ? [{ '?column?': 1 }] : [] };
    if (/INSERT INTO lead_interactions/.test(sql)) { llamadas.push(['nota', params[1]]); return { rows: [] }; }
    return { rows: [] };
  },
}));
vi.mock('../src/modules/permissions/permissions.service.js', () => ({
  explicarPermisos: async () => ({ mapa: permisos }),
}));
vi.mock('../src/modules/leads/lead.service.js', () => ({
  updateLead: async (id, data) => { llamadas.push(['updateLead', id, data]); return {}; },
  reassign: async (id, a) => { llamadas.push(['reassign', id, a]); return { responsable_id: a }; },
  mergeLeads: async (d) => { llamadas.push(['mergeLeads', d]); return { loser_ids: d.loserIds }; },
}));
vi.mock('../src/modules/proceso/proceso.model.js', () => ({
  ajustarPaso: async (id, d) => { llamadas.push(['ajustarPaso', id, d]); return { clave: 'paso_2' }; },
  anadirSeguimiento: async (id, d) => { llamadas.push(['anadirSeguimiento', id, d]); return { clave: 'seguimiento_5' }; },
}));

const esc = await import('../src/modules/mcp/mcp.escritura.js');

const TODOS = { 'mcp.escribir_prospectos': true, 'leads.edit': true, 'leads.assign': true, 'proceso.trabajar': true };
// Una admin del campus 1 (ve todo el campus) y una gestora que solo ve lo suyo.
const admin = { userId: 1, role: 'admin', soloLoSuyo: false, alcance: null, proyectos: [{ id: 1, sociedad_id: 1 }], projectIds: [1] };
const gestora = { userId: 7, role: 'gestor', soloLoSuyo: true, alcance: [7], proyectos: [{ id: 1, sociedad_id: 1 }], projectIds: [1] };

beforeEach(() => { permisos = { ...TODOS }; llamadas.length = 0; pasoPendiente = null; });

describe('quién tiene las herramientas', () => {
  it('sin el permiso, no hay herramientas que escriban', async () => {
    permisos = { 'leads.edit': true };
    expect(await esc.puedeEscribirProspectos(1)).toBe(false);
  });
  it('con el permiso, sí', async () => {
    expect(await esc.puedeEscribirProspectos(1)).toBe(true);
  });
  it('las cuatro van marcadas como de escritura, y unir como destructiva', () => {
    expect(esc.HERRAMIENTAS_ESCRITURA.map((h) => h.nombre)).toEqual([
      'cambiar_formacion_prospecto', 'mover_paso_prospecto', 'reasignar_prospecto', 'unir_prospectos_duplicados']);
    expect(esc.HERRAMIENTAS_ESCRITURA.every((h) => h.soloLectura === false)).toBe(true);
    expect(esc.HERRAMIENTAS_ESCRITURA.find((h) => h.nombre === 'unir_prospectos_duplicados').destructiva).toBe(true);
  });
});

describe('las puertas', () => {
  it('un prospecto de otro campus: no', async () => {
    await expect(esc.cambiarFormacion(admin, { prospecto_id: 12, formacion_id: 200, motivo: 'del anuncio' }))
      .rejects.toMatchObject({ code: 'MCP_PROSPECTO_FUERA' });
  });
  it('una gestora no toca el prospecto de otra', async () => {
    await expect(esc.cambiarFormacion(gestora, { prospecto_id: 13, formacion_id: 100, motivo: 'del anuncio' }))
      .rejects.toMatchObject({ code: 'MCP_PROSPECTO_FUERA' });
  });
  it('sin el permiso de la pantalla, tampoco desde Claude', async () => {
    permisos = { 'mcp.escribir_prospectos': true };
    await expect(esc.cambiarFormacion(admin, { prospecto_id: 10, formacion_id: 100, motivo: 'del anuncio' }))
      .rejects.toMatchObject({ code: 'MCP_SIN_PERMISO' });
    expect(llamadas).toEqual([]);
  });
});

describe('formación de interés', () => {
  it('la del campus del prospecto se pone, con nota en la ficha', async () => {
    const r = await esc.cambiarFormacion(gestora, { prospecto_id: 10, formacion_id: 100, motivo: 'conjunto «EC - Máster de prueba»' });
    expect(r).toMatchObject({ hecho: true, formacion: 'Máster de prueba' });
    expect(llamadas[0]).toEqual(['updateLead', 10, { producto_interes_id: 100 }]);
    expect(llamadas[1][1]).toMatch(/^🤖 Desde Claude \(MCP\): formación de interés/);
  });
  it('una de otro campus, no', async () => {
    await expect(esc.cambiarFormacion(admin, { prospecto_id: 10, formacion_id: 200, motivo: 'del anuncio' }))
      .rejects.toMatchObject({ code: 'MCP_FORMACION_DE_OTRO_CAMPUS' });
  });
});

describe('paso y próximo contacto', () => {
  it('con paso pendiente, el próximo contacto mueve ese paso', async () => {
    pasoPendiente = { id: 55, clave: 'paso_2' };
    await esc.moverPaso(admin, { prospecto_id: 10, accion: 'proximo_contacto', fecha: '2026-12-22', motivo: 'pidió que le llamen el martes' });
    expect(llamadas[0]).toEqual(['ajustarPaso', 55, { fecha_prevista: '2026-12-22', nota: 'pidió que le llamen el martes' }]);
  });
  it('sin paso pendiente, le añade un seguimiento ese día', async () => {
    await esc.moverPaso(admin, { prospecto_id: 10, accion: 'proximo_contacto', fecha: '2026-12-22', motivo: 'terminó los pasos' });
    expect(llamadas[0]).toEqual(['anadirSeguimiento', 10, { fecha_prevista: '2026-12-22' }]);
  });
  it('marcar hecho sin paso pendiente avisa de que use el próximo contacto', async () => {
    await expect(esc.moverPaso(admin, { prospecto_id: 10, accion: 'marcar_hecho', motivo: 'ya hablaron' }))
      .rejects.toMatchObject({ code: 'MCP_SIN_PASO' });
  });
});

describe('reasignar', () => {
  it('a alguien del campus, sí', async () => {
    await esc.reasignar(admin, { prospecto_id: 10, gestora_id: 8, motivo: 'reparto de la cola' });
    expect(llamadas[0]).toEqual(['reassign', 10, 8]);
  });
  it('a alguien que no trabaja en ese campus, no', async () => {
    await expect(esc.reasignar(admin, { prospecto_id: 10, gestora_id: 9, motivo: 'reparto de la cola' }))
      .rejects.toMatchObject({ code: 'MCP_DESTINO_FUERA_DEL_CAMPUS' });
  });
  it('quien solo ve lo suyo no lo pasa fuera de su alcance', async () => {
    await expect(esc.reasignar(gestora, { prospecto_id: 10, gestora_id: 8, motivo: 'reparto' }))
      .rejects.toMatchObject({ code: 'FUERA_DE_TU_EQUIPO' });
  });
});

describe('unir duplicados', () => {
  it('del mismo campus, con el comentario de auditoría', async () => {
    const r = await esc.unirDuplicados(admin, { prospecto_id: 10, duplicado_ids: [11, 11, 10], motivo: 'mismo correo y teléfono' });
    expect(r.unidos).toEqual([11]);
    expect(llamadas[0][1]).toMatchObject({ winnerId: 10, loserIds: [11], userId: 1, comment: 'Desde Claude (MCP): mismo correo y teléfono' });
  });
  it('de otro campus, no (y además no es de su alcance)', async () => {
    await expect(esc.unirDuplicados(admin, { prospecto_id: 10, duplicado_ids: [12], motivo: 'mismo correo' }))
      .rejects.toMatchObject({ code: 'MCP_PROSPECTO_FUERA' });
    expect(llamadas).toEqual([]);
  });
});
