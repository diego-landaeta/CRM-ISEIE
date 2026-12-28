import { z } from 'zod';

// POST /api/zadarma/llamar. Solo el prospecto: la extensión y el campus salen
// de la sesión y de la ficha, nunca de la petición.
export const llamarSchema = z.object({
  lead_id: z.coerce.number().int().positive(),
});

// POST /api/zadarma/telefono y /marcar: hablar desde el navegador (23/12/2026).
const campus = z.coerce.number().int().positive().max(2147483647);
export const telefonoSchema = z.object({ project_id: campus });
// GET /api/zadarma/historial: de una empresa, o de un campus sin empresa.
export const historialSchema = z.object({ issuerId: campus.optional(), projectId: campus.optional(), mias: z.enum(['0', '1']).default('1') })
  .refine((q) => q.issuerId || q.projectId, 'Falta la empresa o el campus');
export const lineaSchema = z.object({ project_id: campus, sigue: z.boolean() });
export const marcarSchema = z.union([
  z.object({ lead_id: campus }),
  z.object({ project_id: campus, numero: z.string().trim().min(3, 'Escribe el número').max(40, 'Ese número es demasiado largo') }),
]);

// Una extensión interna de la centralita: solo cifras (100, 101…).
const extension = z.string().trim().regex(/^\d{2,8}$/, 'La extensión son de 2 a 8 cifras (por ejemplo, 100).');

const listaDeExtensiones = z.array(z.object({
  user_id: z.coerce.number().int().positive(),
  // Vacío o null: se le quita.
  extension: z.union([extension, z.literal(''), z.null()]).transform((v) => v || null),
})).min(1).max(200);

// PUT /api/zadarma/extensiones
export const extensionesSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  extensiones: listaDeExtensiones,
});

// Por empresa (23/12/2026).
export const issuerSchema = z.coerce.number().int().positive().max(2147483647);
export const extensionesEmpresaSchema = z.object({ extensiones: listaDeExtensiones });
const opcional = z.string().trim().max(200).optional().transform((v) => v || undefined);
export const cuentaSchema = z.object({
  api_key: opcional,
  api_secret: opcional,
  zona_horaria: opcional,
  // A quién avisar cuando queda poco saldo. Vacío: a nadie.
  aviso_saldo_correo: z.union([z.literal(''), z.string().trim().email('Ese correo no es válido').max(200)]).optional(),
  aviso_saldo_minimo: z.coerce.number().min(0, 'El saldo mínimo no puede ser negativo').max(10000).optional(),
});

// El aviso de Zadarma. Llega como formulario: todo son cadenas. Solo se exige
// lo que hace falta para decidir; el resto se lee con cuidado en el servicio.
export const avisoSchema = z.object({
  event: z.string().max(40),
}).passthrough();
