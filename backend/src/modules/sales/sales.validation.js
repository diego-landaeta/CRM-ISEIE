import { z } from 'zod';
import { envioFacturaSchema, datosFiscalesSchema } from '../factura-automatica/factura-automatica.validation.js';
import { fechaInicioCurso } from '../conversions/conversion.validation.js';
import { compartidasSchema } from '../conversions/compartidas.js';

const PAYMENT_METHODS = ['transferencia', 'tarjeta', 'efectivo', 'paypal', 'fraccionado'];

// POST /api/sales — registro de venta histórica o del día.
// Por la fecha (< hoy o = hoy) el backend infiere si es retroactiva (etiqueta interna).
// Crea: lead manual + status convertido + conversion + pago si importe_pagado > 0.
export const createSaleSchema = z.object({
  project_id: z.number().int().positive('project_id requerido'),
  // lead_id opcional: si viene, se salta createManualLead y se crea la conversion
  // sobre ese lead (caso "cliente existente, busca y selecciona"). Si no viene,
  // se crea lead nuevo con nombre+email/telefono.
  lead_id: z.number().int().positive().optional().nullable(),
  nombre: z.string().min(1, 'Nombre requerido').max(200).optional(),
  email: z.string().email('Email inválido').transform((v) => v.toLowerCase().trim()).optional().nullable().or(z.literal('')),
  telefono: z.string().max(50).optional().nullable().or(z.literal('')),
  // Documento fiscal para factura (NIF/CIF/NIE/cédula/RFC/etc) — opcional.
  identificacion_fiscal: z.string().max(50).optional().nullable().or(z.literal('')),
  // Dirección fiscal — texto libre, opcional.
  direccion_fiscal: z.string().max(500).optional().nullable().or(z.literal('')),
  producto_interes_id: z.number().int().positive('Producto requerido'),
  importe_total: z.number().positive('Importe debe ser positivo'),
  importe_pagado: z.number().min(0).optional(),
  metodo_pago: z.enum(PAYMENT_METHODS).optional().nullable(),
  fecha_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato fecha: YYYY-MM-DD'),
  // Inicio del curso pactado (#767). Aquí opcional: este esquema lo usa también
  // Conciliación, que crea la venta de un cargo de Stripe ya cobrado. La exige
  // el controlador de POST /api/ventas («Registrar venta») si el producto tiene
  // curso de Moodle (CRM#1036).
  fecha_inicio: fechaInicioCurso().optional().nullable(),
  notas: z.string().max(2000).optional().nullable(),
  // VENTA SIN GESTORA: se crea de cero y no es de nadie. Quien puede pedirlo lo
  // decide el permiso `conversions.sin_gestora`, y eso se comprueba en el
  // controlador: aqui solo se acepta la palabra.
  sin_gestora: z.boolean().optional(),
  // VENTA DE OTRA GESTORA: se elige el prospecto y la venta queda de quien lo
  // lleva. Se guarda en la venta, no se deja al COALESCE con el responsable del
  // lead: si manana reasignan el prospecto, la venta seguiria contando para la
  // persona equivocada.
  vendedora_id: z.number().int().positive().optional().nullable(),
  // ASIGNÁRMELA Y REGISTRAR LA VENTA (CRM-ISEIE#951, gemela de CRM#1337): el
  // prospecto es de otra gestora (o de una que ya no está) y quien registra
  // se lo lleva ella. Reasigna el lead y fija la venta a nombre de quien
  // registra, en el mismo paso. Se valida en el controlador el permiso de
  // registrar venta; como el destino es siempre quien hace la llamada, no
  // hace falta el permiso de reasignar prospectos de cualquiera.
  tomar_prospecto: z.boolean().optional(),
  // CREAR OTRA IGUALMENTE (CRM#898): el alumno ya tiene una venta de este
  // programa y quien registra dice que es otra compra. Queda apuntado quién.
  forzar: z.boolean().optional(),
  // FICHA PARECIDA CON VENTA O COBRO (#1021/#1430): como `forzar` arriba,
  // pero para la ficha parecida (no la venta repetida).
  forzar_ficha_parecida: z.boolean().optional(),
  // «Enviar factura automáticamente: Sí / No» y «Enviar a este correo» (#764, 24/11).
  envio_factura: envioFacturaSchema.optional(),
  // Los datos fiscales de la persona (25/11): ver conversion.validation.js.
  datos_fiscales: datosFiscalesSchema.partial().optional(),
  // Cuotas para pago fraccionado. Validado además en el service que sumen el total.
  installments: z.array(z.object({
    importe_previsto: z.number().positive('Importe de cuota debe ser > 0'),
    fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato fecha de cuota: YYYY-MM-DD'),
  })).optional(),
}).refine(
  // Con `sin_gestora` basta el nombre. Lo normal es exigir correo o telefono
  // --sin uno de los dos no hay a quien escribir-- pero esta venta se registra
  // precisamente cuando no hay nada mas: una matricula de mostrador, un cobro
  // que llego por otro sitio. Pedir un correo inventado seria peor que no
  // pedir nada.
  (d) => d.lead_id || (d.sin_gestora && d.nombre)
    || (d.nombre && ((d.email && d.email.length > 0) || (d.telefono && d.telefono.length > 0))),
  { message: 'Selecciona un cliente existente o proporciona nombre + email/teléfono', path: ['nombre'] }
).refine(
  // Si metodo_pago='fraccionado', exigimos al menos 2 cuotas y que sumen el total.
  (d) => {
    if (d.metodo_pago !== 'fraccionado') return true;
    if (!Array.isArray(d.installments) || d.installments.length < 2) return false;
    const sum = d.installments.reduce((a, it) => a + it.importe_previsto, 0);
    return Math.abs(sum - d.importe_total) < 0.01;
  },
  { message: 'Pago fraccionado requiere ≥2 cuotas que sumen el importe_total', path: ['installments'] }
);

// GET /api/ventas/facturado — lo facturado del Dashboard (#224). El periodo es
// opcional: sin fechas es todo el historico, que es lo que pinta «Programas
// mas vendidos». Una fecha mal escrita es un 400, no un periodo inventado.
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD');
export const facturadoQuerySchema = z.object({
  from: FECHA.optional(),
  to: FECHA.optional(),
  responsableId: z.coerce.number().int().positive().optional(),
  // Todas · Solo compartidas · Solo enteras (#186).
  compartidas: compartidasSchema.optional(),
}).passthrough();
