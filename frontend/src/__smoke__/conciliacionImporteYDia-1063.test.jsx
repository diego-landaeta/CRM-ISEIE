// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1063 (gemela de CRM#1452) · Conciliación › Cargos de Stripe: el cobro apuntado a mano el mismo
  día y por el mismo importe sale como candidato aunque la tarjeta sea de otra
  persona. Se avisa en ámbar («compruébalo»), no es «Seguro» y se enlaza igual.
*/

const permisos = vi.hoisted(() => ({ mapa: { 'stripe.edit': true } }));
const red = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => red.get(...a), post: (...a) => red.post(...a) } }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 3, nombre: 'Psiko' }, activeIssuerId: null }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' }, permissions: permisos.mapa }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.mapa[k] === true }) }));

import CargosStripePestana from '@/modules/accounting/pages/conciliacion/CargosStripePestana';

const COBRO = { id: 1000, conversion_id: 721, importe: 380, fecha: '2026-11-23', metodo: 'tarjeta', lead_id: 4, alumno: 'Lucía Prado', email: 'lucia@x.test', programa: 'Curso', factura_id: 5, factura_codigo: '2026/0312', por: 'importe', otrosCargos: 0 };
const CARGOS = [{
  project_id: 3, proyecto: 'Psiko', description: null, lead_id: null, conversion_id: null, moneda: 'EUR', ficha: null,
  id: 243509, stripe_id: 'ch_madre', importe: 380, fecha: '2026-11-23', customer_name: 'Carmen Soto', customer_email: null,
  cobros: [COBRO], ventas: [], seguro: false, sugerencia: 'enlazar',
}];
const RESPUESTA = {
  success: true,
  data: { cargos: CARGOS, meses: [{ mes: '2026-11', cargos: 1, importe: 380 }],
    resumen: { cargos: 1, importe: 380, seguros: 0, importeSeguros: 0, conCobro: 1, conVenta: 0, sinVenta: 0 } },
};

beforeEach(() => {
  permisos.mapa = { 'stripe.edit': true };
  red.get.mockReset().mockResolvedValue(RESPUESTA);
  red.post.mockReset().mockResolvedValue({ success: true, data: {} });
});
afterEach(cleanup);

const pintar = () => render(<MemoryRouter><CargosStripePestana /></MemoryRouter>);

describe('#1063 · candidato por el importe y el día', () => {
  it('sale el cobro de la gestora con el aviso de comprobarlo, sin «Seguro»', async () => {
    pintar();
    expect(await screen.findByText('Carmen Soto')).toBeInTheDocument();
    const aviso = screen.getByTestId('casa-por-importe');
    expect(aviso).toHaveTextContent('Casa por el importe y el día (otro nombre en la tarjeta: compruébalo)');
    expect(aviso).toHaveTextContent('factura 2026/0312');
    expect(screen.queryByText('Seguro')).not.toBeInTheDocument();
    expect(screen.getByText('Lucía Prado')).toBeInTheDocument();
  });

  it('«Enlazar» lo deja en ese cobro (la ruta de #892), sin crear otro', async () => {
    pintar();
    await screen.findByText('Carmen Soto');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Enlazar$/ })); });
    expect(red.post).toHaveBeenCalledWith('/stripe-payments/243509/link', { conversionPaymentId: 1000 });
  });
});
