import { z } from 'zod';

// POST /api/zadarma/llamar. Solo el prospecto: la extensión y el campus salen
// de la sesión y de la ficha, nunca de la petición.
export const llamarSchema = z.object({
  lead_id: z.coerce.number().int().positive(),
});

// Una extensión interna de la centralita: solo cifras (100, 101…).
const extension = z.string().trim().regex(/^\d{2,8}$/, 'La extensión son de 2 a 8 cifras (por ejemplo, 100).');

const listaDeExtensiones = z.array(z.object({
  user_id: z.coerce.number().int().positive(),
  // Vacío o null: se le quita.
  extension: z.union([extension, z.literal(''), z.null()]).transform((v) => v || null),
})).min(1).max(200);

function sinRepetidas(d, ctx) {
  const vistas = new Map();
  d.extensiones.forEach((x, i) => {
    if (!x.extension) return;
    if (vistas.has(x.extension)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['extensiones', i, 'extension'], message: `La extensión ${x.extension} está repetida.` });
    }
    vistas.set(x.extension, i);
  });
}

// PUT /api/zadarma/extensiones
export const extensionesSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  extensiones: listaDeExtensiones,
}).superRefine(sinRepetidas);

// Por empresa (23/12/2026).
export const issuerSchema = z.coerce.number().int().positive().max(2147483647);
export const extensionesEmpresaSchema = z.object({ extensiones: listaDeExtensiones }).superRefine(sinRepetidas);
const opcional = z.string().trim().max(200).optional().transform((v) => v || undefined);
export const cuentaSchema = z.object({ api_key: opcional, api_secret: opcional, zona_horaria: opcional });

// El aviso de Zadarma. Llega como formulario: todo son cadenas. Solo se exige
// lo que hace falta para decidir; el resto se lee con cuidado en el servicio.
export const avisoSchema = z.object({
  event: z.string().max(40),
}).passthrough();
