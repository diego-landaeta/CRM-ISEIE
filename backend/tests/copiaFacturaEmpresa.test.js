import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Copia de cada factura enviada al correo de facturación de la empresa (Diego, 03/12/2026).
 *   npx vitest run tests/copiaFacturaEmpresa.test.js
 */
process.env.LOG_LEVEL = 'silent';
const correos = [];
let emisor = { email: 'facturacion@empresa.test' };
vi.mock('../src/shared/config/db.js', () => ({
  query: vi.fn(async (sql) => (/FROM invoice_issuers/.test(sql) ? { rows: emisor ? [emisor] : [] } : { rows: [] })),
  default: { query: vi.fn(async () => ({ rows: [] })) },
}));
vi.mock('../src/shared/services/marca.service.js', () => ({ marcaDeLaEmpresa: vi.fn(async () => null) }));
vi.mock('../src/shared/services/brevo.service.js', () => ({
  sendEmail: vi.fn(async (c) => { correos.push(c); return { sent: true }; }),
}));
const { copiaALaEmpresa, destinatariosDe } = await import('../src/modules/invoices/invoices.copia-empresa.js');

const INV = { id: 7, issuer_id: 3, issuer_email: 'vieja@empresa.test', codigo: '2026/0042', tipo: 'factura',
  cliente_nombre: 'Alumna Prueba', total: 156, moneda: 'EUR', project_id: 2, issuer_razon_social: 'Empresa SL' };
const PDF = [{ name: '2026-0042.pdf', content: 'JVBERi0=' }];

beforeEach(() => { correos.length = 0; emisor = { email: 'facturacion@empresa.test' }; });

describe('copia de la factura a la empresa', () => {
  it('va al correo de facturación de AHORA, con el mismo PDF, sin repetirse', async () => {
    const r = await copiaALaEmpresa({ inv: INV, para: 'alumna@example.com', attachment: PDF });
    expect(r.sent).toBe(true);
    expect(correos).toHaveLength(1);
    const c = correos[0];
    expect(c.to).toEqual([{ email: 'facturacion@empresa.test' }]);
    expect(c.attachment).toBe(PDF);
    expect(c.subject).toBe('Copia · Factura 2026/0042 enviada a Alumna Prueba');
    expect(c.htmlContent).toContain('alumna@example.com');
    expect(c.clave).toBe('factura-copia-empresa-7-alumna@example.com');
    expect(c.projectId).toBe(2);
  });

  it('sin correo en la empresa usa el que quedó en la factura; sin ninguno, no manda nada', async () => {
    emisor = null;
    await copiaALaEmpresa({ inv: INV, para: 'alumna@example.com', attachment: PDF });
    expect(correos[0].to).toEqual([{ email: 'vieja@empresa.test' }]);
    correos.length = 0;
    const r = await copiaALaEmpresa({ inv: { ...INV, issuer_email: null }, para: 'alumna@example.com', attachment: PDF });
    expect(r).toMatchObject({ sent: false, reason: 'SIN_CORREO' });
    expect(correos).toHaveLength(0);
  });

  it('varias direcciones: una copia a cada una; la del cliente no se repite', async () => {
    emisor = { email: 'a@empresa.test, B@empresa.test; alumna@example.com' };
    await copiaALaEmpresa({ inv: INV, para: 'Alumna@example.com', attachment: PDF });
    expect(correos[0].to).toEqual([{ email: 'a@empresa.test' }, { email: 'b@empresa.test' }]);
    expect(destinatariosDe('x, no-es-correo, y@z.es')).toEqual([{ email: 'y@z.es' }]);
  });

  it('un presupuesto lo dice así', async () => {
    await copiaALaEmpresa({ inv: { ...INV, tipo: 'proforma' }, para: 'alumna@example.com', attachment: PDF });
    expect(correos[0].subject).toBe('Copia · Presupuesto 2026/0042 enviada a Alumna Prueba');
  });
});
