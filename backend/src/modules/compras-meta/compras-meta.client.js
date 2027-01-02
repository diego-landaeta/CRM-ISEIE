const BASE = 'https://graph.facebook.com/v19.0';
const ESPERA_MS = 20_000;

/** Un evento por petición: si uno va mal, Meta rechaza el lote entero. No lanza. */
export async function enviarEvento({ pixelId, token, evento, codigoPrueba = null }) {
  let res; let datos;
  try {
    res = await fetch(`${BASE}/${pixelId}/events`, {
      method: 'POST',
      // El token va en el cuerpo: en la dirección acabaría en los registros.
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [evento], access_token: token, ...(codigoPrueba ? { test_event_code: codigoPrueba } : {}) }),
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    datos = await res.json();
  } catch {
    return { estado: 'sin_confirmar', detalle: 'Meta no ha contestado' };
  }
  if (Number(datos?.events_received) >= 1) return { estado: 'aceptada', detalle: null };
  const e = datos?.error;
  const detalle = String(e?.error_user_msg || e?.message || `Meta ha contestado ${res.status}`).split(token).join('•••').slice(0, 300);
  return { estado: res.status >= 500 || e?.is_transient ? 'sin_confirmar' : 'error', detalle };
}
