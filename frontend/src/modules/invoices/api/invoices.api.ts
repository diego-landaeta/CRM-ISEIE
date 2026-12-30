import client, { getAccessToken } from '@/shared/api/client';
import { motivoNifNoValido, nifEstrictoPara } from '@/shared/lib/nifCliente';

export interface InvoiceItem {
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
}

export interface Issuer {
  id: number;
  project_id: number | null;
  razon_social: string;
  // Nombre corto para el selector cuando dos emisoras comparten razón social
  // (misma sociedad, distinto logo). No se imprime en la factura.
  alias?: string | null;
  nif: string;
  direccion: string | null;
  ciudad: string | null;
  cp: string | null;
  pais: string | null;
  email: string | null;
  telefono: string | null;
  iban: string | null;
  /** BIC/SWIFT del banco; sale debajo del IBAN en las facturas por transferencia. */
  bic?: string | null;
  serie: string | null;
  logo_url: string | null;
  pie_default: string | null;
  activo: boolean;
  es_default: boolean;
  fiscal_status?: { ready: boolean; missing: string[] };
}

export interface CreateInvoiceBody {
  projectId: number;
  conversionId?: number;
  leadId?: number;
  issuerId?: number;
  clienteNombre: string;
  clienteNif: string;
  clienteDireccion: string;
  clienteCiudad: string;
  clienteCp: string;
  clientePais?: string;
  clienteEmail?: string | null;
  clienteTelefono?: string | null;
  items: InvoiceItem[];
  ivaPct?: number;
  ivaIncluido?: boolean;
  leyendaIva?: string | null;
  notas?: string;
  metodoPago: 'transferencia' | 'deposito' | 'tarjeta' | 'tarjeta_stripe' | 'efectivo' | 'bizum' | 'paypal' | 'fraccionado' | 'otro';
  /** Empresa o particular. Decide el rótulo del cliente en el PDF. */
  clienteTipo?: 'empresa' | 'particular';
  piePago?: string;
  /** Moneda de la factura (ISO). Importes manuales en esa divisa, sin conversión. Default EUR. */
  moneda?: string;
  /** Obligatorio si moneda != EUR: importe total en euros (contabilidad). */
  totalEur?: number | null;
  tipo?: 'normal' | 'proforma';
  /** true = crear como BORRADOR (sin numero fiscal, datos fiscales opcionales) */
  borrador?: boolean;
  /** «Emitir igualmente» cuando el CRM avisa de que pasa de lo cobrado de la venta. */
  permitirMasDeLoCobrado?: boolean;
  /** «Emitir igualmente» tras el aviso de posible duplicada (CRM#819). */
  confirmar_duplicada?: boolean;
}

export interface ProjectInvoicingConfig {
  id: number;
  nombre: string;
  factura_pie_default: string | null;
  factura_serie_default: string;
  factura_metodo_default: string | null;
  datos_fiscales?: Record<string, unknown>;
}

export interface InvoiceSequence {
  ano: number;
  serie: string;
  ultimo_numero: number;
}

export interface CambioFecha {
  campo: 'fecha_emision' | 'fecha_pago' | 'numero';
  valor_anterior: string | null;
  valor_nuevo: string | null;
  creado_at: string;
  usuario_nombre: string | null;
}

export interface Invoice {
  id: number;
  codigo: string | null;
  ano: number;
  numero: number | null;
  fecha_emision: string;
  fecha_pago: string | null;
  /** Entre qué fechas puede ir la de emisión (la serie va en orden). Solo en GET /invoices/:id. */
  margen_fecha?: import('../components/AvisoFechaEnOrden').MargenFecha;
  huecos_serie?: import('../components/AvisoFechaEnOrden').HuecoSerie[];
  cliente_nombre: string;
  /** 'empresa' o 'particular'. Decide el rótulo del cliente en el PDF. */
  cliente_tipo?: string | null;
  cliente_nif: string;
  /** Para saber si es «nueva» y su NIF tiene que valer (CRM#1396). */
  created_at?: string | null;
  cliente_direccion?: string;
  cliente_ciudad?: string;
  cliente_cp?: string;
  cliente_pais?: string;
  cliente_email: string | null;
  cliente_telefono?: string | null;
  total: number;
  base_imponible?: number;
  iva_pct: number;
  iva_importe?: number;
  iva_incluido?: boolean;
  estado: 'borrador' | 'emitida' | 'enviada' | 'pagada' | 'cancelada';
  /** Solo en GET /:id de un borrador: qué falta para poder emitir. */
  faltantes?: string[];
  sent_at: string | null;
  /** La factura salió sola sin mandarse: «No se envía automáticamente: la envía la gestora» (#764). */
  envio_nota?: string | null;
  notas?: string | null;
  leyenda_iva?: string | null;
  items?: InvoiceItem[];
  conversion_id?: number | null;
  lead_id?: number | null;
  tipo?: 'normal' | 'rectificativa' | 'proforma';
  rectifica_id?: number | null;
  rectifica_codigo?: string | null;
  /** Qué es la factura: la de una venta nueva, una cuota de una venta anterior,
   *  o una suelta que no cuelga de ninguna venta. */
  clase?: 'venta' | 'cuota' | 'parte' | 'suelta';
  /** De cuándo es la venta, para poder decir «cuota de una venta del 6/7». */
  fecha_de_la_venta?: string | null;
  /** Lo que falta por cobrar de la venta: lo que propone «Cobrada» en una proforma. */
  pendiente_de_la_venta?: number | string | null;
  /** Sin cobro propio, marcada como pagada, y la venta tiene más facturado que
   *  cobrado: el dinero de esta factura no existe. */
  sospecha_duplicada?: boolean;
  motivo_rectificacion?: string | null;
  // Vista por sociedad
  project_id?: number | null;
  proyecto_nombre?: string | null;
  issuer_id?: number | null;
  issuer_razon_social?: string | null;
  /** Origen del cobro (p.ej. 'tarjeta_stripe' → factura generada por un pago Stripe). */
  metodo_pago?: string | null;
  moneda?: string | null;
  /** Importe en la divisa internacional (manual). El total va siempre en euros. */
  total_divisa?: number | string | null;
  /** Gestora responsable del lead de la factura. */
  gestora_nombre?: string | null;
  /** Anulada (CRM#793): cuándo, por qué, quién y con qué abono. Sigue contando: su abono la deja a cero. */
  anulada_at?: string | null;
  motivo_anulacion?: string | null;
  anulada_por_nombre?: string | null;
  anulada_abono_codigo?: string | null;
  /** 3.1.12: las rectificativas que la abonan (códigos) y cuánto suman. */
  abonos_codigos?: string | null;
  abonado_total?: number | string | null;
  /** CRM#1301: es la última de su serie (solo esa vuelve a la cola sin dejar hueco). */
  es_ultima_de_serie?: boolean;
  /** CRM#1301: tiene una rectificativa que la abona. */
  tiene_abono?: boolean;
  /** CRM#1301: es de una venta de quien mira (la gestora, las suyas; la líder, las de su equipo). */
  en_mi_alcance?: boolean;
  /** CRM-ISEIE#615: registro visible de cada cambio de fecha o de número de una emitida. */
  cambios_fecha?: CambioFecha[];
}

/**
 * ¿Factura EMITIDA? Con número fiscal y no en borrador (CRM#793). Incluye la
 * proforma YA APROBADA: toma número de la misma serie fiscal, así que con
 * número cuenta igual (CRM#1324). Una emitida no se borra ni se cambia: se
 * anula con su motivo y sale su abono. Es la misma regla que el servidor
 * (invoices.inmutable.js), que responde 409.
 */
export function esFacturaEmitida(inv: Pick<Invoice, 'tipo' | 'estado' | 'numero'>): boolean {
  return inv.estado !== 'borrador' && inv.numero != null;
}

/** Lo que se dice al pasar el ratón por un botón que una emitida no tiene. */
export const NO_SE_CAMBIA_EMITIDA =
  'Emitida: no se puede borrar ni cambiar. Si hay que dejarla sin efecto, «Anular» con el motivo (sale su abono).';

export interface LeadConversion {
  id: number;
  producto_contratado: string | null;
  producto_contratado_id: number | null;
  importe_total: number | string | null;
  importe_pagado: number | string | null;
  metodo_pago: string | null;
  fecha_conversion: string | null;
  producto_nombre: string | null;
  producto_precio: number | string | null;
  /** Lo cobrado que aún no tiene factura. */
  por_facturar?: number | string | null;
}

export interface LeadFiscalData {
  id: number;
  nombre: string;
  email: string | null;
  telefono: string | null;
  identificacion_fiscal: string | null;
  direccion_fiscal: string | null;
  ciudad_fiscal: string | null;
  codigo_postal_fiscal: string | null;
  pais_fiscal: string | null;
  conversiones?: LeadConversion[];
}

export interface FiscalRegimen {
  id: number;
  project_id: number | null;
  clave: string | null;
  nombre: string;
  aplica_iva: boolean;
  iva_pct: number;
  coletilla: string | null;
  orden: number;
  activo: boolean;
}

export interface TemplateBlock {
  id: string;
  type: 'logo' | 'emisor' | 'cliente' | 'meta' | 'items' | 'totales' | 'pie' | 'texto' | 'coletilla';
  x: number; y: number; w: number; h: number;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  color?: string;
  text?: string;
  // Encabezados editables de la tabla de ítems (bloque 'items').
  cols?: { desc?: string; cant?: string; precio?: string; total?: string };
}
export interface InvoiceTemplate {
  id: number;
  project_id: number | null;
  issuer_id: number | null;
  issuer_nombre?: string | null;
  nombre: string;
  page_size: string;
  layout: TemplateBlock[];
  es_default: boolean;
  activo: boolean;
  condicion_pais: string | null; // null/'todos' | 'espana' | 'extranjero'
}

export interface VentaSinFactura {
  conversion_id: number;
  /** El campus de la venta (lo usa «Emitir proforma» cuando arriba hay una empresa). */
  project_id?: number | null;
  /** Lo ya cobrado: con algún cobro, su factura sale de la cola, no de una proforma (21/10). */
  importe_pagado?: number | string | null;
  /** Su primer cobro, el que espera en la cola: «factúrala desde la cola» lleva a él (CRM#1043). */
  primer_cobro_id?: number | null;
  lead_id: number;
  cliente_nombre: string;
  /** 'empresa' o 'particular'. Decide el rótulo del cliente en el PDF. */
  cliente_tipo?: string | null;
  producto_contratado: string | null;
  importe_total: number;
  fecha_conversion: string | null;
  metodo_pago: string | null;
}

export const invoicesApi = {
  /** `faltanDatos`: solo las que piden «Completar datos» (CRM#1396). */
  list: (params: { projectId?: number; issuerId?: number; estado?: string; search?: string; from?: string; to?: string; tipo?: string; faltanDatos?: 1; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v != null && v !== '' && qs.set(k, String(v)));
    return client.get<Invoice[]>(`/invoices?${qs}`);
  },
  /** Con los mismos filtros de fecha y estado que la lista (#233). */
  stats: (params: { projectId?: number | null; issuerId?: number | null; from?: string; to?: string; estado?: string }) => {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set('projectId', String(params.projectId));
    if (params.issuerId) qs.set('issuerId', String(params.issuerId));
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.estado) qs.set('estado', params.estado);
    return client.get<{ total: number; emitidas: number; enviadas: number; pagadas: number; canceladas: number; total_facturado: number; total_cobrado: number; total_iva: number }>(`/invoices/stats?${qs}`);
  },
  ventasSinFactura: (projectId: number, periodo: { from?: string; to?: string } = {}) => client.get<VentaSinFactura[]>(
    `/invoices/ventas-sin-factura?${new URLSearchParams({ projectId: String(projectId), ...(periodo.from ? { from: periodo.from } : {}), ...(periodo.to ? { to: periodo.to } : {}) })}`),
  get: (id: number) => client.get<Invoice>(`/invoices/${id}`),
  byConversion: (conversionId: number) => client.get<Invoice | null>(`/invoices/by-conversion/${conversionId}`),
  /** Con `conversionId`, la factura de esa venta: si el alumno dio sus datos fiscales (#452), vienen esos. */
  leadFiscalData: (leadId: number, conversionId?: number | null) =>
    client.get<LeadFiscalData>(`/invoices/lead-fiscal/${leadId}${conversionId ? `?conversionId=${conversionId}` : ''}`),
  create: (body: CreateInvoiceBody) => client.post<Invoice>('/invoices', body),
  /** Editar una factura en BORRADOR (solo admin/superadmin). */
  update: (id: number, body: Partial<CreateInvoiceBody> & { fechaEmision?: string }) => client.patch<Invoice>(`/invoices/${id}`, body),
  // Ruta absoluta para <a>/window.open: incluye el base path del deploy
  // (/crm/ en prod, /testeo/ en staging, / en ISEIE) — si no, nginx da 404.
  pdfUrl: (id: number) => `${(import.meta.env.BASE_URL || '/').replace(/\/$/, '')}/api/invoices/${id}/pdf`,
  // Abre el PDF descargandolo CON el token (una navegacion normal de pestana NO
  // manda el header Authorization -> daria 401). Lo abre como blob URL.
  /** vista='gestor' → copia con el importe NETO liquidado por Stripe (no la del alumno).
   *  enEuros → la misma factura totalizada en euros, no en su divisa. */
  openPdf: async (id: number, preliminar = false, vista?: 'gestor', enEuros = false): Promise<void> => {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    const tok = getAccessToken();
    const qs = preliminar ? '?preliminar=1'
      : vista === 'gestor' ? '?vista=gestor'
      : enEuros ? '?moneda=eur' : '';
    const res = await fetch(`${base}/api/invoices/${id}/pdf${qs}`, {
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
      credentials: 'include',
    });
    if (!res.ok) {
      let msg = 'No se pudo abrir el PDF';
      try { const j = await res.json(); msg = j.error || msg; } catch { /* noop */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank');
    if (!w) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  // Descarga el PDF como archivo (attachment). preliminar=true fuerza la vista
  // previa con marca de agua (no exige datos completos del cliente).
  downloadPdf: async (id: number, filename: string, preliminar = false, forzar = false, vista?: 'gestor'): Promise<void> => {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    const tok = getAccessToken();
    const qs = preliminar ? '?preliminar=1' : (vista === 'gestor' ? (forzar ? '?vista=gestor&forzar=1' : '?vista=gestor') : (forzar ? '?forzar=1' : ''));
    const res = await fetch(`${base}/api/invoices/${id}/pdf${qs}`, {
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
      credentials: 'include',
    });
    if (!res.ok) {
      let msg = 'No se pudo descargar el PDF';
      try { const j = await res.json(); msg = j.error || msg; } catch { /* noop */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) throw new Error('El PDF llegó vacío. Vuelve a intentarlo.');
    const url = URL.createObjectURL(blob);
    // El enlace DEBE estar en el documento: si se hace click sobre un <a> suelto,
    // algunos navegadores lo ignoran en silencio y la descarga "no hace nada".
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 60000);
  },
  send: (id: number, email?: string) => client.post(`/invoices/${id}/send`, email ? { email } : {}),
  /** «Por enviar» › «Enviar por WhatsApp» (25/11): marca la factura como enviada por WhatsApp. */
  enviadaPorWhatsapp: (id: number) => client.post(`/invoices/${id}/enviada-whatsapp`, {}),
  markPaid: (id: number, fechaPago?: string) => client.post(`/invoices/${id}/mark-paid`, fechaPago ? { fechaPago } : {}),
  // «Cobrada» en una proforma: apunta el cobro en la venta y la proforma pasa a factura.
  cobrarProforma: (id: number, body: { importe: number; fecha: string; metodo?: string | null; notas?: string | null; referencia?: string | null }) =>
    client.post<Invoice>(`/invoices/${id}/cobrar-proforma`, body),
  // Cancelar un borrador o una proforma, con su motivo.
  cancel: (id: number, motivo: string) => client.post(`/invoices/${id}/cancel`, { motivo }),
  // Anular una factura EMITIDA (CRM#793): con su motivo; sale su abono.
  anular: (id: number, motivo: string) =>
    client.post<{ factura: Invoice; abono: Invoice | null }>(`/invoices/${id}/anular`, { motivo }),
  // Eliminar un borrador o una proforma. Una emitida da 409: se anula.
  remove: (id: number) => client.delete<{ id: number; codigo: string | null }>(`/invoices/${id}`),
  // Eliminar una EMITIDA por error (CRM#1034): con su motivo; sin enviar, sin
  // cobro y la última de su serie. Si no, 409 NO_SE_PUEDE_ELIMINAR.
  eliminarPorError: (id: number, motivo: string) =>
    client.post<{ id: number; codigo: string | null }>(`/invoices/${id}/eliminar-por-error`, { motivo }),
  // «Devolver a la cola de facturación» (CRM#1301): una mal emitida y sin enviar,
  // la última de su serie; su cobro vuelve a la cola. Si no, 409 NO_SE_PUEDE_DEVOLVER.
  devolverACola: (id: number, motivo: string) =>
    client.post<{ id: number; codigo: string | null; numero: number | null; payment_id: number | null; conversion_id: number | null; factura_automatica_en_pausa: boolean }>(
      `/invoices/${id}/devolver-a-cola`, { motivo }),
  rectificar: (id: number, body: { motivo: string; parcial?: number | null; issuerId?: number }) =>
    client.post<Invoice & { anulada_automaticamente?: boolean }>(`/invoices/${id}/rectificar`, body),
  // Facturas con abono por el total pero sin marcar anuladas (CRM-ISEIE#1025): para
  // revisarlas en la pantalla de Facturas y marcarlas a mano.
  pendientesDeAnular: (projectId: number) =>
    client.get<Array<Pick<Invoice, 'id' | 'codigo' | 'total' | 'fecha_emision' | 'cliente_nombre'> & { abonado: number | string }>>(
      `/invoices/pendientes-de-anular?projectId=${projectId}`),
  marcarAnuladaPorAbono: (id: number) => client.post<Invoice>(`/invoices/${id}/marcar-anulada-por-abono`, {}),
  // Corregir una factura ya emitida/pagada (IVA, datos, concepto) — admin only.
  corregir: (id: number, body: {
    // El numero se puede cambiar desde la pantalla de edicion: el servidor
    // comprueba que este libre y dice quien lo tiene si no lo esta.
    numero?: number;
    exento?: boolean; ivaPct?: number; ivaIncluido?: boolean;
    items?: InvoiceItem[];
    clienteNombre?: string; clienteNif?: string; clienteDireccion?: string;
    clienteCiudad?: string; clienteCp?: string; clientePais?: string;
    clienteEmail?: string; clienteTelefono?: string;
  }) => client.patch<Invoice>(`/invoices/${id}/corregir`, body),
  /** Cambiar SOLO las fechas (emisión y/o pago) de una factura — admin o permiso editar_fechas_factura. */
  // `arrastrarAnteriores` (09/12/2026): mover también a esa fecha las anteriores de la serie que lo impiden.
  updateFechas: (id: number, body: { fechaEmision?: string; fechaPago?: string; arrastrarAnteriores?: boolean }) =>
    client.patch<Invoice & { arrastradas?: Array<{ id: number; codigo: string; fechaAntes: string }> }>(`/invoices/${id}/fechas`, body),
  /** Asociar una factura existente a una venta (conversión) del cliente — Opción B. */
  asociarVenta: (id: number, conversionId: number) => client.patch<Invoice>(`/invoices/${id}/asociar`, { conversionId }),
  /** Validar y emitir un borrador (opcionalmente completando datos del cliente). */
  emitir: (id: number, patch?: Partial<{ clienteNombre: string; clienteNif: string; clienteDireccion: string; clienteCiudad: string; clienteCp: string; clientePais: string; clienteEmail: string | null; clienteTelefono: string | null; permitirMasDeLoCobrado: boolean; confirmar_duplicada: boolean }>) => client.post<Invoice>(`/invoices/${id}/emitir`, patch || {}),
  // `numero`: el margen de fechas de ese otro número (al cambiarlo en la edición).
  getOne: (id: number, numero?: number) => client.get<Invoice>(`/invoices/${id}${numero ? `?numero=${numero}` : ''}`),
  /** Completar datos fiscales del cliente en una factura YA emitida (auto-emitida al pagar). */
  completarDatos: (id: number, patch: Partial<{ clienteNombre: string; clienteNif: string; clienteDireccion: string; clienteCiudad: string; clienteCp: string; clientePais: string; clienteEmail: string | null; clienteTelefono: string | null }>) => client.post<Invoice>(`/invoices/${id}/completar-datos`, patch),
  listIssuers: (projectId?: number) => client.get<Issuer[]>(`/invoices/issuers${projectId ? `?projectId=${projectId}` : ''}`),
  createIssuer: (body: Partial<Issuer> & { razonSocial: string; nif: string; projectId?: number | null }) => client.post<Issuer>('/invoices/issuers', body),
  updateIssuer: (id: number, body: Record<string, unknown>) => client.patch<Issuer>(`/invoices/issuers/${id}`, body),
  deleteIssuer: (id: number) => client.delete(`/invoices/issuers/${id}`),
  uploadIssuerLogo: (id: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return client.post<Issuer>(`/invoices/issuers/${id}/logo`, fd);
  },
  deleteIssuerLogo: (id: number) => client.delete<Issuer>(`/invoices/issuers/${id}/logo`),
  listRegimenes: (projectId: number) => client.get<FiscalRegimen[]>(`/invoices/regimenes?projectId=${projectId}`),
  resolveRegimen: (projectId: number, p: { productId?: number | null; pais?: string; cp?: string; provincia?: string; tipo?: string; vies?: boolean }) => {
    const q = new URLSearchParams({ projectId: String(projectId) });
    if (p.productId) q.set('productId', String(p.productId));
    if (p.pais) q.set('pais', p.pais);
    if (p.cp) q.set('cp', p.cp);
    if (p.provincia) q.set('provincia', p.provincia);
    if (p.tipo) q.set('tipo', p.tipo);
    if (p.vies) q.set('vies', 'true');
    return client.get<{ clave: string; regimen: FiscalRegimen | null }>(`/invoices/resolve-regimen?${q.toString()}`);
  },
  createRegimen: (body: Partial<FiscalRegimen> & { nombre: string }) => client.post<FiscalRegimen>('/invoices/regimenes', body),
  updateRegimen: (id: number, body: Record<string, unknown>) => client.patch<FiscalRegimen>(`/invoices/regimenes/${id}`, body),
  deleteRegimen: (id: number) => client.delete(`/invoices/regimenes/${id}`),
  listTemplates: (projectId: number) => client.get<InvoiceTemplate[]>(`/invoices/templates?projectId=${projectId}`),
  getTemplate: (id: number) => client.get<InvoiceTemplate>(`/invoices/templates/${id}`),
  createTemplate: (body: { projectId?: number | null; issuerId?: number | null; nombre?: string; pageSize?: string; layout?: TemplateBlock[]; esDefault?: boolean; condicionPais?: string | null }) => client.post<InvoiceTemplate>('/invoices/templates', body),
  updateTemplate: (id: number, body: Record<string, unknown>) => client.patch<InvoiceTemplate>(`/invoices/templates/${id}`, body),
  deleteTemplate: (id: number) => client.delete(`/invoices/templates/${id}`),
  getConfig: (projectId: number) => client.get<ProjectInvoicingConfig>(`/invoices/config?projectId=${projectId}`),
  updateConfig: (body: { projectId: number; piePagoDefault?: string; serieDefault?: string; metodoDefault?: string }) => client.patch('/invoices/config', body),
  listSequences: (projectId: number) => client.get<InvoiceSequence[]>(`/invoices/sequences?projectId=${projectId}`),
  setSequence: (body: { projectId: number; ano: number; serie: string; ultimoNumero: number }) => client.post('/invoices/sequences', body),
};

/*
  Sin DNI se trabaja; sin DNI no sale (Diego, 09/12/2026). La misma regla que
  `backend/src/modules/invoices/nif-para-salir.js`: el DNI/NIF no impide emitir,
  editar ni cambiar fechas, solo descargar el PDF definitivo o enviarla.
*/
export const AVISO_FALTAN_DATOS_FISCALES = 'Faltan los datos fiscales del cliente (DNI/NIF): complétalos para descargarla o enviarla.';

/** ¿Le falta el DNI/NIF del cliente para poder salir? Vacío siempre; en las nuevas, también uno que no vale. */
export function faltaNifCliente(inv: Partial<Invoice>): boolean {
  const nif = String(inv.cliente_nif ?? '').trim();
  if (!nif || nif === '—') return true;
  return nifEstrictoPara(inv) && motivoNifNoValido(inv.cliente_nif, inv.cliente_pais) !== null;
}

// Helper (frontend): campos fiscales del cliente que faltan en una factura.
// Espeja invoiceFaltantes del backend ('—' = placeholder de vacio). En las
// facturas nuevas el NIF, además, tiene que valer (CRM#1396, Diego 08/12).
export function invoiceFaltantes(inv: Partial<Invoice>): string[] {
  const vacio = (v?: string | null) => !v || String(v).trim() === '' || String(v).trim() === '—';
  const faltan: string[] = [];
  if (vacio(inv.cliente_nombre)) faltan.push('nombre');
  if (vacio(inv.cliente_nif)) faltan.push('NIF/DNI');
  else if (nifEstrictoPara(inv)) {
    const motivo = motivoNifNoValido(inv.cliente_nif, inv.cliente_pais);
    if (motivo) faltan.push(`NIF/DNI válido (el que tiene ${motivo})`);
  }
  if (vacio(inv.cliente_direccion)) faltan.push('dirección');
  if (vacio(inv.cliente_ciudad)) faltan.push('ciudad');
  if (vacio(inv.cliente_cp)) faltan.push('código postal');
  if (vacio(inv.cliente_pais)) faltan.push('país');
  return faltan;
}
