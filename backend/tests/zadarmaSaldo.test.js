import { describe, it, expect, beforeEach, vi } from 'vitest';

/** Aviso de saldo bajo en Zadarma (23/12/2026): un correo al día por empresa. */
const saldos = vi.hoisted(() => vi.fn());
const sendEmail = vi.hoisted(() => vi.fn());
vi.mock('../src/modules/zadarma/zadarma.empresa.js', () => ({ saldosQueSeVigilan: saldos }));
vi.mock('../src/shared/services/brevo.service.js', async (o) => ({ ...(await o()), sendEmail }));
const { avisarSaldos } = await import('../src/jobs/zadarmaSaldoScheduler.js');

const cuenta = (x) => ({ issuer_id: 7, empresa: 'Empresa Uno', correo: 'avisos@ejemplo.test', minimo: 5, moneda: 'EUR', saldo: 5, ...x });
const TARDE = new Date('2026-12-23T18:00:00Z');
beforeEach(() => { saldos.mockReset(); sendEmail.mockReset().mockResolvedValue({ sent: true }); });

describe('aviso de saldo bajo en Zadarma', () => {
  it('avisa con 5 € justos o menos; con más, no', async () => {
    saldos.mockResolvedValue([cuenta(), cuenta({ issuer_id: 8, saldo: 5.01 }), cuenta({ issuer_id: 9, saldo: 0 })]);
    expect(await avisarSaldos({ ahora: TARDE })).toEqual({ empresas: 3, avisos: 2, sin_leer: 0 });
    expect(sendEmail.mock.calls.map(([c]) => c.clave)).toEqual(['zadarma-saldo-7-2026-12-23', 'zadarma-saldo-9-2026-12-23']);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'avisos@ejemplo.test', cuenta: 'crm' });
    expect(sendEmail.mock.calls[0][0].htmlContent).toContain('Empresa Uno');
  });

  it('la clave es del día de Madrid: la misma todo el día y otra al siguiente', async () => {
    saldos.mockResolvedValue([cuenta()]);
    for (const h of ['2026-12-23T08:30:00Z', '2026-12-23T22:30:00Z', '2026-12-24T09:00:00Z']) await avisarSaldos({ ahora: new Date(h) });
    expect(sendEmail.mock.calls.map(([c]) => c.clave)).toEqual(['zadarma-saldo-7-2026-12-23', 'zadarma-saldo-7-2026-12-23', 'zadarma-saldo-7-2026-12-24']);
  });

  it('antes de las 9 de Madrid ni pregunta el saldo', async () => {
    expect(await avisarSaldos({ ahora: new Date('2026-12-23T07:59:00Z') })).toEqual({ omitido: 'fuera de hora' });
    expect(saldos).not.toHaveBeenCalled();
  });

  it('si una empresa no contesta, las demás avisan igual; lo repetido no cuenta', async () => {
    saldos.mockResolvedValue([cuenta({ error: 'sin respuesta' }), cuenta({ issuer_id: 8 }), cuenta({ issuer_id: 9 })]);
    sendEmail.mockResolvedValueOnce({ sent: true }).mockResolvedValueOnce({ sent: false, reason: 'YA_ENVIADO' });
    expect(await avisarSaldos({ ahora: TARDE })).toEqual({ empresas: 3, avisos: 1, sin_leer: 1 });
  });
});
