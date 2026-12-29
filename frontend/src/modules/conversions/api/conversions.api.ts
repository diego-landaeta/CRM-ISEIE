import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';
import type { CamposBloqueoCobro } from './cobroBloqueo';

/** Qué saldrá al guardar un cobro (CRM#1338). */
export interface DocumentoAlCobrar {
  documento: 'factura' | 'proforma' | 'ninguno';
  cuando: 'ya' | 'mas_tarde' | 'a_mano' | 'ya_facturada';
  titulo: string;
  porque: string | null;
  que_hacer: string | null;
  numero_previsto: string | null;
  /** CRM#1454: la factura iría después de un número que falta en la serie. */
  hueco_antes?: { numeros: string[]; texto: string } | null;
  proforma?: { id: number; codigo: string } | null;
  factura?: { id: number; codigo: string } | null;
}

/** El documento de una cuota en la ficha de la venta (CRM#1338). */
export interface DocumentoDeCuota {
  cuota_id: number;
  tipo: 'factura' | 'factura_total' | 'proforma' | 'sin_factura' | 'pendiente';
  factura: { id: number; codigo: string } | null;
  texto: string;
  payment_id?: number;
  accion: 'emitir' | 'en_cola' | null;
}

// 'deposito' (depósito bancario), 15/10: con 'transferencia', las dos que avisan al
// webhook de transferencias (Conexión).
export type MetodoPago = 'tarjeta' | 'tarjeta_stripe' | 'transferencia' | 'deposito' | 'efectivo' | 'bizum' | 'paypal' | 'fraccionado' | 'otro';

/** Las formas de cobro que llevan referencia del banco (y disparan el webhook de transferencias). */
export const METODOS_BANCARIOS: ReadonlyArray<string> = ['transferencia', 'deposito'];

export interface Payment extends CamposBloqueoCobro {
  id: number;
  conversion_id?: number;
  importe: number | string;
  fecha: string;
  notas?: string | null;
  metodo?: string | null;
  /** Referencia del banco de una transferencia o un depósito. */
  referencia?: string | null;
  cuota_numero?: number | string | null;
  pagado_por_stripe?: boolean;
  created_at?: string;
  // Factura de ESTE pago (una factura por pago). Null si aún no tiene.
  factura_id?: number | null;
  factura_codigo?: string | null;
  factura_estado?: string | null;
  factura_tipo?: string | null;
  cliente_nif?: string | null;
  cliente_direccion?: string | null;
  cliente_ciudad?: string | null;
  cliente_cp?: string | null;
  cliente_pais?: string | null;
  factura_items?: unknown;
}

/** Una venta de CUALQUIER alumno encontrada al buscar destino (CRM-ISEIE#1143). */
export interface VentaDestino {
  id: number;
  lead_id: number;
  producto_contratado: string | null;
  importe_total: number | string;
  importe_pagado: number | string;
  importe_pendiente: number | string;
  lead_nombre: string | null;
  lead_email: string | null;
}

export interface Conversion {
  id: number;
  lead_id?: number;
  project_id?: number;
  producto_contratado: string;
  producto_contratado_id?: number | null;
  /** La baja del alumno en esta venta (CRM#1113 / #1455), si la tiene. */
  baja_fecha?: string | null;
  /** Se cobra por una suscripción de Stripe activa y no tiene plan de cuotas (CRM#1570): no está «vencida». */
  suscripcion_sin_plan?: boolean;
  /** Vencida (CRM#1570): con plan, alguna cuota pasada sin cobrar; sin plan, el compromiso pasado (salvo suscripción activa). */
  vencida?: boolean;
  importe_total: number | string;
  importe_pagado: number | string;
  metodo_pago?: MetodoPago | null;
  fecha_conversion: string;
  fecha_compromiso_pago?: string | null;
  /** Inicio del curso pactado (#767); null en las ventas que no la tienen. */
  fecha_inicio?: string | null;
  notas_pago?: string | null;
  payments_count?: number;
  payments?: Payment[];
  installments?: Installment[];
  lead_nombre?: string;
  product_nombre?: string;
  created_at?: string;
  // Multi-item + descuento + IVA
  items?: ConversionItem[];
  subtotal_bruto?: number | string | null;
  descuento_tipo?: 'none' | 'pct' | 'monto';
  descuento_valor?: number | string;
  descuento_importe?: number | string;
  base_imponible?: number | string | null;
  iva_pct?: number | string;
  iva_importe?: number | string | null;
  iva_incluido?: boolean;
  iva_exento?: boolean;
}

// Cuota de un plan de pago fraccionado. Cuando se cobra, se enlaza a un pago
// (payment_id) y ese pago genera su factura (factura_*).
export interface Installment extends CamposBloqueoCobro {
  id: number;
  numero: number;
  importe_previsto: number | string;
  fecha_vencimiento: string;
  fecha_cobro?: string | null;
  importe_cobrado?: number | string | null;
  metodo?: string | null;
  pagado_por_stripe?: boolean;
  concepto?: string | null;
  /** CRM#1438: devuelta, en disputa o disputa perdida/ganada, con su nota. */
  incidencia?: string | null;
  incidencia_nota?: string | null;
  payment_id?: number | null;
  factura_id?: number | null;
  factura_codigo?: string | null;
  factura_estado?: string | null;
  factura_tipo?: string | null;
  cliente_nif?: string | null;
  cliente_direccion?: string | null;
  cliente_ciudad?: string | null;
  cliente_cp?: string | null;
  cliente_pais?: string | null;
}

export interface ConversionItem {
  id: number;
  product_id?: number | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number | string;
  subtotal: number | string;
  orden?: number;
}

export interface CreateConversionInput {
  lead_id: number;
  project_id: number;
  producto_contratado: string;
  importe_total: number;
  importe_pagado: number;
  metodo_pago: MetodoPago;
  fecha_compromiso_pago?: string | null;
  fecha_conversion: string;
  /** Inicio del curso pactado con el alumno (#767). Obligatoria desde el formulario. */
  fecha_inicio: string;
  notas_pago?: string | null;
}

export interface AddPaymentInput {
  importe: number;
  fecha: string;
  notas?: string | null;
  metodo?: MetodoPago | null;
  referencia?: string | null;
  // Solo cuando el usuario confirma que son dos cobros iguales de verdad.
  permitir_duplicado?: boolean;
}

/** Una venta de un producto con curso de Moodle que no tiene fecha de inicio (CRM#1036). */
export interface VentaSinFechaInicio {
  id: number;
  project_id: number;
  campus: string;
  lead_id: number;
  alumno: string;
  programa: string | null;
  fecha: string;
  total: number;
  cobrado: number;
  gestora: string | null;
}

type ListParams = Record<string, string | number | undefined> | undefined;

export const conversionsApi = {
  list: (params: ListParams = {}): Promise<ApiResponse<Conversion[]>> => {
    const filtered = Object.fromEntries(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    ) as Record<string, string>;
    const q = new URLSearchParams(filtered).toString();
    return client.get(`/conversions${q ? '?' + q : ''}`);
  },
  getById: (id: number): Promise<ApiResponse<Conversion>> =>
    client.get(`/conversions/${id}`),
  byLead: (leadId: number): Promise<ApiResponse<Conversion[]>> =>
    client.get(`/conversions/by-lead/${leadId}`),
  create: (data: CreateConversionInput): Promise<ApiResponse<Conversion>> =>
    client.post('/conversions', data),
  update: (id: number, data: Partial<Conversion>): Promise<ApiResponse<Conversion>> =>
    client.patch(`/conversions/${id}`, data),
  // Las ventas ya hechas de productos con curso de Moodle sin fecha de inicio (CRM#1036).
  sinFechaInicio: (projectId: number): Promise<ApiResponse<VentaSinFechaInicio[]>> =>
    client.get('/conversions/sin-fecha-inicio', { params: { projectId } }),
  remove: (id: number, data: { reason: string; motivo?: string | null }): Promise<ApiResponse<void>> =>
    client.delete(`/conversions/${id}`, { data } as any),
  addPayment: (id: number, data: AddPaymentInput): Promise<ApiResponse<Payment>> =>
    client.post(`/conversions/${id}/payments`, data),
  // aviso: la comisión de la gestora ya estaba pagada y no se ha rebajado (CRM#1230).
  removePayment: (paymentId: number): Promise<ApiResponse<{ message: string; aviso?: string | null }>> =>
    client.delete(`/conversions/payments/${paymentId}`),
  // CRM#1433/CRM-ISEIE#1024: mover un cobro a otra venta (se apuntó en la equivocada).
  // El comentario es obligatorio (revisión de Diego/molinangel, 14/12): es dinero, no se mueve sin rastro.
  movePayment: (paymentId: number, destinoConversionId: number, comentario: string): Promise<ApiResponse<{ origenId: number; destinoId: number; aviso?: string | null }>> =>
    client.patch(`/conversions/payments/${paymentId}/mover/${destinoConversionId}`, { comentario }),
  // CRM-ISEIE#1143 (construido desde cero): ventas de CUALQUIER alumno del mismo campus, para elegir destino.
  buscarDestino: (paymentId: number, q: string): Promise<ApiResponse<VentaDestino[]>> =>
    client.get(`/conversions/payments/${paymentId}/buscar-destino?q=${encodeURIComponent(q)}`),
  // CRM#1433/CRM-ISEIE#1024 (revisión del 28/12): reduce el cobro a lo que de verdad
  // corresponde (no lo borra entero) cuando solo una parte es de más.
  refundExcess: (paymentId: number, comentario?: string): Promise<ApiResponse<{ message: string; devuelto: number; importeFinal: number; borrado: boolean; aviso?: string | null }>> =>
    client.patch(`/conversions/payments/${paymentId}/devolver-exceso`, comentario ? { comentario } : {}),
  generateInstallments: (
    id: number,
    data: {
      num_cuotas?: number;
      importe_total?: number;
      fecha_inicio?: string;
      installments?: Array<{ importe_previsto: number; fecha_vencimiento: string }>;
      concepto?: string;
    },
  ): Promise<ApiResponse<unknown>> =>
    client.post(`/conversions/${id}/installments/generate`, data),
  listInstallments: (id: number): Promise<ApiResponse<any[]>> =>
    client.get(`/conversions/${id}/installments`),
  /** CRM#1338: qué documento saldrá al guardar un cobro de `importe` (solo mira). */
  documentoAlCobrar: (id: number, importe: number, fecha?: string): Promise<ApiResponse<DocumentoAlCobrar>> =>
    client.get(`/conversions/${id}/documento-al-cobrar?importe=${encodeURIComponent(importe)}${fecha ? `&fecha=${encodeURIComponent(fecha)}` : ''}`),
  /** CRM#1338: el documento de cada cuota de la venta, para su ficha. */
  documentosCuotas: (id: number): Promise<ApiResponse<DocumentoDeCuota[]>> =>
    client.get(`/conversions/${id}/documentos-cuotas`),
  payInstallment: (
    instId: number,
    data: { importe_cobrado: number; fecha_cobro?: string; metodo?: string | null; notas?: string | null; referencia?: string | null; confirmar?: boolean },
  ): Promise<ApiResponse<any>> =>
    client.post(`/conversions/installments/${instId}/pay`, data),
  updateInstallment: (
    instId: number,
    data: { importe_previsto?: number; fecha_vencimiento?: string },
  ): Promise<ApiResponse<any>> =>
    client.patch(`/conversions/installments/${instId}`, data),
  deleteInstallment: (instId: number): Promise<ApiResponse<void>> =>
    client.delete(`/conversions/installments/${instId}`),
  editPaidInstallment: (
    instId: number,
    data: { fecha_cobro?: string; importe_cobrado?: number; metodo?: string | null; referencia?: string | null },
  ): Promise<ApiResponse<any>> =>
    client.patch(`/conversions/installments/${instId}/paid`, data),
  unpayInstallment: (instId: number): Promise<ApiResponse<any>> =>
    client.post(`/conversions/installments/${instId}/unpay`, {}),

  // Devoluciones (FASE DE PRUEBA)
  listRefunds: (conversionId: number): Promise<ApiResponse<Refund[]>> =>
    client.get(`/conversions/${conversionId}/refunds`),
  createRefund: (conversionId: number, data: { importe: number; fecha?: string; motivo?: string | null }): Promise<ApiResponse<Refund>> =>
    client.post(`/conversions/${conversionId}/refunds`, data),
  removeRefund: (refundId: number): Promise<ApiResponse<void>> =>
    client.delete(`/conversions/refunds/${refundId}`),
};

export interface Refund {
  id: number;
  conversion_id: number;
  importe: number | string;
  fecha: string;
  motivo: string | null;
  created_at: string;
  created_by_nombre?: string | null;
}
