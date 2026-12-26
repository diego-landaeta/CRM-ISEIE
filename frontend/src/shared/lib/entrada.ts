/**
 * La web por la que entró un prospecto: solo el host, sin «www.»
 * («mxn.iseie.com», «cl.fonoaprende.com»). Prueba las direcciones por orden (la
 * de la ficha, la de su origen) y se queda con la primera que sea una dirección.
 * Los enlaces de seguimiento de los correos de Brevo no son una web: «enlace de
 * un correo». Es la misma regla que `sqlEntradaDelLead` en el servidor.
 */
export function hostDeEntrada(...urls: (string | null | undefined)[]): string | null {
  for (const u of urls) {
    if (typeof u !== 'string' || !u.trim()) continue;
    let host = '';
    try { host = new URL(u.trim()).hostname.toLowerCase().replace(/^www\./, ''); } catch { continue; }
    if (!host) continue;
    return /(brevo\.net|sendib)/.test(host) ? 'enlace de un correo' : host;
  }
  return null;
}
