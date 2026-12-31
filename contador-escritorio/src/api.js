/**
 * Lo que el contador le dice al CRM (rutas /api/horas/contador/*). Entra con el
 * correo y la contraseña de la persona y se queda solo con la clave del equipo.
 */
export const CRMS = [
  { id: '360', nombre: 'CRM 360', url: 'https://360crm.tech/crm/api' },
  { id: 'iseie', nombre: 'CRM ISEIE', url: 'https://crm.iseie.com/api' },
  { id: '360-pruebas', nombre: 'CRM 360 (pruebas)', url: 'https://360crm.tech/testeo/api' },
  { id: 'iseie-pruebas', nombre: 'CRM ISEIE (pruebas)', url: 'https://crm.iseie.com/staging/api' },
];

/** Solo valen los de la lista: la contraseña nunca sale hacia otra dirección. */
export function urlDelCrm(id) {
  const c = CRMS.find((x) => x.id === id);
  if (!c) throw new Error('Elige tu CRM.');
  return c.url;
}

export class ErrorCrm extends Error {
  constructor(mensaje, { estado = null, codigo = null } = {}) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
  }

  /** Qué se hace con un envío que ha fallado: 'entrar', 'aviso', 'apartar' o 'reintentar'. */
  get que() {
    if (this.codigo === 'FALTA_AVISO') return 'aviso';
    if (this.estado === 401 || this.estado === 403) return 'entrar';
    if (this.estado === 409 || this.estado === 422) return 'apartar';
    // Sin red, 429, 5xx o el módulo apagado (404): no se pierde nada, se vuelve a probar.
    return 'reintentar';
  }
}

export class Api {
  constructor({ url, clave = null, fetchImpl = globalThis.fetch }) {
    this.url = `${String(url).replace(/\/+$/, '')}/horas/contador`;
    this.clave = clave;
    this.fetch = fetchImpl;
  }

  async pedir(metodo, ruta, { json, imagen, timeoutMs = 30_000 } = {}) {
    const headers = this.clave ? { Authorization: `Bearer ${this.clave}` } : {};
    let body;
    if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
    if (imagen !== undefined) { headers['Content-Type'] = 'image/webp'; body = imagen; }
    let r;
    try {
      r = await this.fetch(`${this.url}${ruta}`, { method: metodo, headers, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new ErrorCrm('No se pudo llegar al CRM.');
    }
    let datos = null;
    try { datos = await r.json(); } catch { /* un 502 no es JSON */ }
    if (!r.ok) throw new ErrorCrm(datos?.error || `El CRM respondió ${r.status}.`, { estado: r.status, codigo: datos?.code });
    return datos?.data;
  }

  entrar(email, password, equipo) { return this.pedir('POST', '/entrar', { json: { email, password, equipo } }); }
  salir() { return this.pedir('POST', '/salir', { json: {} }); }
  estado() { return this.pedir('GET', '/estado'); }
  aceptar(version) { return this.pedir('POST', '/aceptar', { json: { version } }); }
  crearTarea(nombre, projectId) { return this.pedir('POST', '/tareas', { json: { nombre, project_id: projectId || null } }); }
  tramo(t) { return this.pedir('POST', '/tramo', { json: t }); }

  captura({ id, ...datos }, imagen) {
    const q = new URLSearchParams(Object.entries(datos).map(([k, v]) => [k, String(v)]));
    return this.pedir('PUT', `/captura/${id}?${q}`, { imagen });
  }
}
