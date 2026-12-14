import type { CommissionRule } from '../api/commissions.api';

/**
 * Una regla es única por campus, gestora y producto («todas las ventas» cuenta
 * como un producto más). Añadir otra igual no crea una segunda: el servidor le
 * cambia el porcentaje a la que había. Estas dos funciones sirven para decírselo
 * a quien la añade, en vez de un «Regla guardada» que no cuenta lo que ha pasado.
 */

interface Nueva { project_id: string | number; user_id: string | number; product_id: string | number | null }

/** La regla que ya ocupa ese sitio, o null si la que se añade es nueva. */
export function reglaQueYaExiste(reglas: CommissionRule[], nueva: Nueva): CommissionRule | null {
  const producto = nueva.product_id ? Number(nueva.product_id) : null;
  return reglas.find((r) => r.project_id === Number(nueva.project_id)
    && r.user_id === Number(nueva.user_id)
    && (r.product_id ?? null) === producto) || null;
}

const pct = (n: number | string): string => `${Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`;

/** El aviso tras guardar: nuevo, cambiado (de cuánto a cuánto) o igual que estaba. */
export function avisoAlGuardarRegla(previa: CommissionRule | null, nuevoPct: number | string): { title: string; description?: string } {
  if (!previa) return { title: 'Regla guardada' };
  const quien = previa.user_nombre || 'Esta gestora';
  const paraQue = previa.product_id ? (previa.product_nombre || 'ese producto') : 'todas las ventas';
  if (Number(previa.pct) === Number(nuevoPct)) {
    return { title: 'Regla guardada', description: `${quien} ya tenía una regla para ${paraQue}, con el mismo ${pct(nuevoPct)}.` };
  }
  return { title: 'Regla cambiada', description: `${quien} ya tenía una regla para ${paraQue}: pasa del ${pct(previa.pct)} al ${pct(nuevoPct)}.` };
}

/**
 * El porcentaje que se ha escrito en una regla, o null si no vale: vacío, algo
 * que no es un número o fuera de 0–100. Un campo vacío no es un 0 %.
 */
export function pctEscrito(valor: string): number | null {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(texto)) return null;
  const n = Number(texto);
  return n >= 0 && n <= 100 ? n : null;
}
