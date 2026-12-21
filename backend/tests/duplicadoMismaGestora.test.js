import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

// La misma persona, la misma gestora (Diego, 14/12/2026).
//
// En un campus, una gestora daba de alta a mano a quien le escribía por WhatsApp; al
// rellenar luego el formulario de la web, la rueda (o Make) se lo daba a la otra.
// La misma persona acababa con dos fichas y dos gestoras escribiéndole.
//
// Ahora, en las altas automáticas, si la persona ya tiene ficha en el campus, el
// prospecto es para la gestora de esa ficha, siempre que siga en el reparto de
// hoy. Y la rueda no se mueve. Además, al fusionar, la ficha que se queda deja de
// estar marcada como duplicada de la que se cierra, y su aviso de la cola se
// cierra. Gestoras e ids inventados.

const PRIMERA = 11, SEGUNDA = 49, BAJA = 77;
const consultas = [];
let responsableDeLaOriginal = PRIMERA;
let reparto = [{ id: PRIMERA }, { id: SEGUNDA }];

const cliente = {
  query: vi.fn(async (sql, params) => {
    consultas.push({ sql, params });
    if (/FROM project_queue_state/.test(sql)) return { rows: [{ id: 1, last_assigned_index: 0 }] };
    if (/SELECT responsable_id FROM leads WHERE id = \$1/.test(sql)) return { rows: [{ responsable_id: responsableDeLaOriginal }] };
    if (/SELECT u\.id FROM users u/.test(sql)) return { rows: [{ id: params[1] }] };
    if (/INSERT INTO leads/.test(sql)) return { rows: [{ id: 900, project_id: params[0], responsable_id: params[6] }] };
    return { rows: [], rowCount: 0 };
  }),
  release: vi.fn(),
};

vi.mock('../src/shared/config/db.js', () => ({
  getClient: vi.fn(async () => cliente),
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
}));
vi.mock('../src/modules/leads/reparto.js', () => ({ gestoresDelReparto: vi.fn(async () => reparto) }));
vi.mock('../src/modules/leads/pais.js', () => ({ paisDeEntrada: vi.fn(async () => null), paisDelFormulario: () => null, sqlPaisDelLead: () => 'NULL' }));

const leadModel = await import('../src/modules/leads/lead.model.js');

const alta = (extra = {}) => leadModel.createLeadWithRoundRobin({
  projectId: 4, nombre: 'Persona Prueba', email: 'persona@example.com', telefono: null,
  productoInteresId: null, notas: null, landingUrl: null, duplicadoDe: 500,
  utms: { utm_source: 'webhook', utm_medium: 'api' }, customFields: {},
  preferirGestoraDelDuplicado: true, ...extra,
});
const rueda = () => consultas.filter((c) => /UPDATE project_queue_state/.test(c.sql));

beforeEach(() => {
  consultas.length = 0; vi.clearAllMocks();
  responsableDeLaOriginal = PRIMERA; reparto = [{ id: PRIMERA }, { id: SEGUNDA }];
});

describe('alta automática de alguien que ya tiene ficha', () => {
  it('va a la gestora de su ficha aunque la rueda diga otra, y la rueda no se mueve', async () => {
    const lead = await alta();
    expect(lead.responsableId).toBe(PRIMERA);
    expect(lead.assignmentSource).toBe('misma_gestora_que_su_ficha');
    expect(rueda()).toHaveLength(0);
  });

  it('va por delante de lo que mande Make (o la asignación por actividad)', async () => {
    const lead = await alta({ forcedResponsableId: SEGUNDA });
    expect(lead.responsableId).toBe(PRIMERA);
    expect(consultas.some((c) => /SELECT u\.id FROM users u/.test(c.sql))).toBe(false);
  });

  it('si su gestora ya no está en el reparto, se reparte como siempre', async () => {
    responsableDeLaOriginal = BAJA;
    const lead = await alta();
    expect(lead.responsableId).toBe(SEGUNDA); // el siguiente de la rueda (último índice 0 → 1)
    expect(lead.assignmentSource).toBe('round_robin');
    expect(rueda()).toHaveLength(1);
  });

  it('si su gestora no está pero Make manda otra, manda Make', async () => {
    responsableDeLaOriginal = BAJA;
    const lead = await alta({ forcedResponsableId: SEGUNDA });
    expect(lead.responsableId).toBe(SEGUNDA);
    expect(lead.assignmentSource).toBe('webhook');
  });

  it('una ficha original sin gestora no cambia nada', async () => {
    responsableDeLaOriginal = null;
    const lead = await alta();
    expect(lead.assignmentSource).toBe('round_robin');
  });

  it('sin duplicado, la rueda de siempre', async () => {
    const lead = await alta({ duplicadoDe: null });
    expect(lead.responsableId).toBe(SEGUNDA);
    expect(rueda()).toHaveLength(1);
  });

  it('el alta a mano (sin la preferencia) se queda con quien la crea', async () => {
    const lead = await alta({ preferirGestoraDelDuplicado: false, forcedResponsableId: SEGUNDA });
    expect(lead.responsableId).toBe(SEGUNDA);
    expect(consultas.some((c) => /SELECT responsable_id FROM leads WHERE id = \$1/.test(c.sql))).toBe(false);
  });
});

describe('las altas automáticas piden la preferencia', () => {
  const leer = (p) => fs.readFileSync(new URL(`../src/modules/${p}`, import.meta.url), 'utf8');
  it.each([
    ['leads/lead.service.js', 1],
    ['forms/form.controller.js', 2],
    ['webhook-tokens/token.controller.js', 1],
  ])('%s', (fichero, veces) => {
    expect(leer(fichero).match(/preferirGestoraDelDuplicado: true/g)?.length).toBe(veces);
  });
});

describe('al fusionar, la que se queda deja de ser «duplicada» de la que se cierra', () => {
  it('quita su marca y cierra su aviso de la cola, solo si apuntaba a la que se cierra', async () => {
    cliente.query.mockImplementation(async (sql, params) => {
      consultas.push({ sql, params });
      if (/SELECT id, project_id, deleted_at, nombre FROM leads WHERE id = \$1/.test(sql)) {
        return { rows: [{ id: params[0], project_id: 4, deleted_at: null, nombre: 'Persona Prueba' }] };
      }
      return { rows: [], rowCount: 0 };
    });
    await leadModel.mergeLeads({ winnerId: 4394, loserIds: [4393], comment: 'misma persona', userId: 3 });
    const quita = consultas.find((c) => /SET lead_duplicado_de = NULL WHERE id = \$1 AND lead_duplicado_de = \$2/.test(c.sql));
    expect(quita?.params).toEqual([4394, 4393]);
    const cola = consultas.find((c) => /UPDATE lead_duplicate_review_queue/.test(c.sql));
    expect(cola?.params).toEqual([4394, 4393, 3]);
    expect(cola.sql).toMatch(/status = 'pending' AND lead_id = \$1 AND original_lead_id = \$2/);
    expect(consultas.some((c) => c.sql === 'COMMIT')).toBe(true);
  });
});
