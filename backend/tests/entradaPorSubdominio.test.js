import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * 15/12/2026 (Diego: «¿podemos poner de qué subdominio llegó… la estadística?»):
 * el informe por campus también por la WEB por la que entró el prospecto.
 */
vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async () => ({ rows: [] }));
  return { query, getClient: vi.fn(), default: { query } };
});

const { query } = await import('../src/shared/config/db.js');
const { paisesDeEntrada, sqlEntradaDelLead } = await import('../src/modules/reports/report.model.js');

beforeEach(() => { query.mockReset(); query.mockResolvedValue({ rows: [] }); });

describe('el informe por subdominio de entrada', () => {
  it('agrupa por la web del prospecto (la de la ficha o la de su origen), no por país', async () => {
    await paisesDeEntrada({ projectId: 1, from: '2026-12-01', to: '2026-12-15', por: 'entrada' });
    const [sql] = query.mock.calls[0];
    expect(sql).toContain(sqlEntradaDelLead('l'));
    expect(sql).toContain(sqlEntradaDelLead('lv'));
    expect(sql).not.toContain('l.pais_origen AS pais');
  });

  it('cada fila trae `entrada` y no `pais`', async () => {
    query.mockResolvedValueOnce({ rows: [{ project_id: '10', campus: 'ISEIE', pais: 'mxn.iseie.com', leads: 3, leads_convertidos: 1, tasa_conversion: '33.3', ventas: 1, clientes: 1, vendido: '100', cobrado: '50' }] });
    const [f] = await paisesDeEntrada({ projectId: 10, from: '2026-12-01', to: '2026-12-15', por: 'entrada' });
    expect(f).toMatchObject({ project_id: 10, entrada: 'mxn.iseie.com', vendido: 100, cobrado: 50 });
    expect(f).not.toHaveProperty('pais');
  });

  it('sin `por`, el de siempre: por país', async () => {
    query.mockResolvedValueOnce({ rows: [{ project_id: '2', campus: 'Psiko', pais: 'MX', leads: 1, leads_convertidos: 0, tasa_conversion: '0', ventas: 0, clientes: 0, vendido: '0', cobrado: '0' }] });
    const [f] = await paisesDeEntrada({ projectId: 2, from: '2026-12-01', to: '2026-12-15' });
    expect(query.mock.calls[0][0]).toContain('l.pais_origen AS pais');
    expect(f).toMatchObject({ pais: 'MX' });
    expect(f).not.toHaveProperty('entrada');
  });

  it('la web: solo el host, sin www; los enlaces de Brevo juntos', () => {
    const sql = sqlEntradaDelLead('l');
    expect(sql).toContain("'^www\\.'");
    expect(sql).toContain("'(brevo\\.net|sendib)'");
    expect(sql).toContain('lead_utms u WHERE u.lead_id = l.id');
  });
});
