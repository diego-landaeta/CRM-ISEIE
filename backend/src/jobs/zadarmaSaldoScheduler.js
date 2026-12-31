import { logger } from '../shared/utils/logger.js';
import { sendEmail } from '../shared/services/brevo.service.js';
import * as P from '../shared/services/email-plantilla.service.js';
import { saldosQueSeVigilan } from '../modules/zadarma/zadarma.empresa.js';
import { enMadrid } from './facturasColaboradorJob.js';
import { vigilar } from './latido.js';

/**
 * Aviso de saldo bajo en Zadarma (Diego, 23/12/2026): sin saldo no salen llamadas.
 *
 * Cada hora, desde las 9 de Madrid, se mira el saldo de cada empresa que tenga puesto
 * un correo en su tarjeta (Integraciones › Zadarma). Si queda lo mismo o menos que su
 * mínimo, sale UN correo al día: lo garantiza la clave, también si el CRM se reinicia.
 */
const TICK_MS = 60 * 60 * 1000;
const DESDE_LAS = 9;
const enEuros = (n, moneda) => n.toLocaleString('es-ES', { style: 'currency', currency: moneda });

export async function avisarSaldos({ ahora = new Date() } = {}) {
  if (enMadrid(ahora).hora < DESDE_LAS) return { omitido: 'fuera de hora' };
  const dia = ahora.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const cuentas = await saldosQueSeVigilan();
  let avisos = 0;
  let sinLeer = 0;
  for (const c of cuentas) {
    if (c.error) {
      sinLeer += 1;
      logger.warn({ issuerId: c.issuer_id, err: c.error }, 'Zadarma: no se pudo leer el saldo');
      continue;
    }
    if (c.saldo > c.minimo) continue;
    const queda = enEuros(c.saldo, c.moneda);
    const correo = P.correo({
      proyecto: { nombre: c.empresa },
      titulo: 'Queda poco saldo en Zadarma',
      resumen: `${c.empresa}: quedan ${queda}`,
      bloques: [
        P.parrafo(`En la cuenta de Zadarma de <strong>${P.esc(c.empresa)}</strong> quedan <strong>${P.esc(queda)}</strong>. Sin saldo, no se puede llamar desde el CRM.`),
        P.boton({ texto: 'Recargar en Zadarma', url: 'https://my.zadarma.com/' }),
        P.nota(`Este aviso sale una vez al día mientras queden ${P.esc(enEuros(c.minimo, c.moneda))} o menos.`),
      ],
    });
    const r = await sendEmail({
      to: c.correo, subject: `Zadarma · ${c.empresa}: quedan ${queda}`, ...correo,
      tags: ['zadarma-saldo', `empresa-${c.issuer_id}`], cuenta: 'crm',
      clave: `zadarma-saldo-${c.issuer_id}-${dia}`,
    });
    if (r?.sent) avisos += 1;
  }
  return { empresas: cuentas.length, avisos, sin_leer: sinLeer };
}

export function startZadarmaSaldoScheduler() {
  vigilar('zadarma_saldo', 'Zadarma: aviso de saldo bajo', () => avisarSaldos(), TICK_MS, {
    frase: 'Mira el saldo de cada empresa y avisa por correo, una vez al día, cuando queda poco.',
    conHora: true, alArrancarMs: 3 * 60 * 1000,
  });
}
