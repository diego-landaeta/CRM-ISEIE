import { z } from 'zod';

// Anular una factura (CRM#793): siempre con su motivo, que queda apuntado.
export const anularSchema = z.object({
  motivo: z.string({ required_error: 'Indica el motivo de la anulación', invalid_type_error: 'Indica el motivo de la anulación' })
    .trim()
    .min(3, 'Indica el motivo de la anulación')
    .max(500, 'El motivo no puede pasar de 500 caracteres'),
});

// Eliminar una emitida por error (CRM#1034): también con su motivo.
export const eliminarPorErrorSchema = z.object({
  motivo: z.string({ required_error: 'Indica por qué se emitió por error', invalid_type_error: 'Indica por qué se emitió por error' })
    .trim()
    .min(3, 'Indica por qué se emitió por error')
    .max(500, 'El motivo no puede pasar de 500 caracteres'),
});

// Devolver a la cola de facturación (CRM#1301): con su motivo, que queda en el Registro.
export const devolverAColaSchema = z.object({
  motivo: z.string({ required_error: 'Indica qué estaba mal en la factura', invalid_type_error: 'Indica qué estaba mal en la factura' })
    .trim()
    .min(3, 'Indica qué estaba mal en la factura')
    .max(500, 'El motivo no puede pasar de 500 caracteres'),
});

// «Cambiar fecha» (PATCH /:id/fechas). `arrastrarAnteriores` (09/12/2026): si la
// fecha nueva choca con facturas anteriores de la serie, moverlas también a esa
// fecha, en la misma transacción.
const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (formato YYYY-MM-DD).').nullable().optional();
export const fechasSchema = z.object({
  fechaEmision: fechaIso,
  fechaPago: fechaIso,
  arrastrarAnteriores: z.boolean().optional().default(false),
});

const itemSchema = z.object({
  descripcion: z.string().min(1),
  cantidad: z.number().positive().default(1),
  precio_unitario: z.number().nonnegative(),
});

export const createInvoiceSchema = z.object({
  projectId: z.number().int().positive(),
  conversionId: z.number().int().positive().optional(),
  // «Emitir igualmente» cuando el CRM avisa de que la factura pasa de lo
  // cobrado de la venta.
  permitirMasDeLoCobrado: z.coerce.boolean().optional(),
  // «Emitir igualmente» cuando el CRM avisa de que ya hay una factura del mismo
  // cliente por el mismo importe en la misma semana (POSIBLE_DUPLICADA, CRM#819).
  confirmar_duplicada: z.boolean().optional(),
  leadId: z.number().int().positive().optional(),
  // 'proforma' = presupuesto no fiscal. 'normal' = factura. (rectificativa va por su ruta)
  tipo: z.enum(['normal', 'proforma']).optional(),
  // true = factura BORRADOR (preliminar sin numero fiscal; datos fiscales opcionales)
  borrador: z.boolean().optional(),
  serie: z.string().max(10).optional(),
  fechaEmision: z.string().optional(),
  clienteNombre: z.string().min(1, 'Nombre cliente requerido'),
  // En proforma los datos fiscales del cliente son opcionales (un presupuesto no
  // exige NIF ni dirección). En factura se exigen vía superRefine (abajo).
  clienteNif: z.string().optional().nullable(),
  clienteDireccion: z.string().optional().nullable(),
  clienteCiudad: z.string().optional().nullable(),
  clienteCp: z.string().optional().nullable(),
  // Sin pais por defecto (23/11/2026: se ponia 'España' a clientes de fuera).
  // Como el NIF: opcional en borrador y proforma, obligatorio al emitir.
  clientePais: z.string().optional().nullable(),
  // Email tolerante: si viene vacío, '—' o con formato inválido → null (no bloquea
  // la emisión de la factura/proforma; muchos clientes no tienen email cargado).
  clienteEmail: z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v ?? null;
      const t = v.trim();
      return (t && t.includes('@') && t.includes('.')) ? t : null;
    },
    z.string().optional().nullable(),
  ),
  clienteTelefono: z.string().optional().nullable(),
  // Empresa o particular: decide el rótulo del cliente en el PDF.
  clienteTipo: z.enum(['empresa', 'particular']).optional().nullable(),
  items: z.array(itemSchema).min(1, 'Al menos un item'),
  ivaPct: z.number().min(0).max(100).optional(),
  ivaIncluido: z.boolean().optional(),
  notas: z.string().optional(),
  // Admite NULL a proposito: la pantalla manda `regimenSel?.coletilla || null`,
  // y cuando la venta no cae en ningun regimen fiscal --Solvenic emitiendo en
  // ICTESS, por ejemplo-- no hay coletilla que poner. Con solo `.optional()`
  // eso reventaba con «Expected string, received null» y no se podia emitir la
  // factura. El modelo ya guardaba `data.leyendaIva || null` sin problema.
  leyendaIva: z.string().optional().nullable(),
  metodoPago: z.enum(['transferencia', 'deposito', 'tarjeta', 'tarjeta_stripe', 'efectivo', 'bizum', 'paypal', 'fraccionado', 'otro']),
  piePago: z.string().optional(),
  issuerId: z.number().int().positive().optional(),
  // Moneda de la factura (opcional). Importes manuales en esa divisa, SIN conversión
  // automática. Por defecto EUR. Ej: 'USD', 'MXN', 'COP', 'CRC', 'ARS'.
  moneda: z.string().trim().min(3).max(8).optional(),
  // Doble moneda MANUAL. Si la factura va en divisa distinta del euro, el importe en
  // EUROS es obligatorio y es el que manda en la contabilidad (total). El importe en
  // divisa se guarda aparte solo para mostrarlo: "1.000,00 USD (920,00 €)".
  totalEur: z.number().nonnegative().optional().nullable(),
}).superRefine((d, ctx) => {
  const enDivisa = d.moneda && String(d.moneda).toUpperCase() !== 'EUR';
  if (enDivisa && (d.totalEur === undefined || d.totalEur === null)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['totalEur'],
      message: 'Indica el importe total en euros (obligatorio al facturar en otra divisa).' });
  }
  if (d.tipo === 'proforma') return; // presupuesto: datos fiscales opcionales
  if (d.borrador === true) return;   // borrador: se completa antes de emitir
  // El NIF/DNI ya no es obligatorio para emitir (Diego, 09/12/2026): sin él la
  // factura se emite, pero no se descarga ni se envía (nif-para-salir.js).
  for (const [field, msg] of [
    ['clienteDireccion', 'Dirección requerida'],
    ['clienteCiudad', 'Ciudad requerida'],
    ['clienteCp', 'Código postal requerido'],
    ['clientePais', 'País requerido'],
  ]) {
    if (!d[field] || !String(d[field]).trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: msg });
    }
  }
});

export const issuerSchema = z.object({
  projectId: z.number().int().positive().optional().nullable(),
  razonSocial: z.string().min(1, 'Razón social requerida'),
  nif: z.string().min(1, 'NIF requerido'),
  direccion: z.string().optional().nullable(),
  ciudad: z.string().optional().nullable(),
  cp: z.string().optional().nullable(),
  pais: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  telefono: z.string().optional().nullable(),
  iban: z.string().optional().nullable(),
  // BIC/SWIFT: 8 u 11 caracteres (BSCHESMMXXX). Vacío = sin BIC.
  bic: z.string().trim().max(20).optional().nullable(),
  serie: z.string().max(10).optional().nullable(),
  logoUrl: z.string().optional().nullable(),
  pieDefault: z.string().optional().nullable(),
  esDefault: z.boolean().optional(),
  activo: z.boolean().optional(),
});

export const setSequenceSchema = z.object({
  projectId: z.number().int().positive(),
  ano: z.number().int().min(2020).max(2100),
  serie: z.string().max(10).default('A'),
  ultimoNumero: z.number().int().min(0),
});

export const updateConfigSchema = z.object({
  projectId: z.number().int().positive(),
  piePagoDefault: z.string().optional(),
  serieDefault: z.string().max(10).optional(),
  metodoDefault: z.enum(['transferencia', 'deposito', 'tarjeta', 'tarjeta_stripe', 'efectivo', 'bizum', 'paypal', 'fraccionado', 'otro']).optional(),
});

// «Cobrada» en una proforma: el cobro que se apunta en la venta.
export const cobrarProformaSchema = z.object({
  importe: z.coerce.number().positive('El importe tiene que ser mayor que 0'),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha: YYYY-MM-DD'),
  // 'deposito' (15/10): con 'transferencia', dispara el webhook de transferencias (206).
  metodo: z.enum(['transferencia', 'deposito', 'tarjeta', 'tarjeta_stripe', 'efectivo', 'bizum', 'paypal', 'otro']).optional().nullable(),
  notas: z.string().max(500).optional().nullable(),
  // La referencia del banco (nº de operación), si la hay.
  referencia: z.string().trim().max(120).optional().nullable(),
});
