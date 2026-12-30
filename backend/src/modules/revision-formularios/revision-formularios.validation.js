import { z } from 'zod';
import { revisarUrl } from '../webhooks-salientes/webhooks-salientes.validation.js';
import { normalizarCorreo, rutaDePagina } from './revision-formularios.reglas.js';

const id = z.number().int().positive().max(2147483647);
const nombreWeb = z.string().trim().min(1, 'Falta el nombre del formulario en la web').max(200);

export const exclusionSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('formulario'), form_template_id: id }).strict(),
  z.object({ tipo: z.literal('formulario_web'), valor: nombreWeb.transform(normalizarCorreo) }).strict(),
  z.object({
    tipo: z.literal('pagina'),
    valor: z.string().max(500).transform(rutaDePagina).refine((v) => v && v !== '/', 'Escribe la dirección de una página, no la de toda la web'),
  }).strict(),
]);

export const cruceSchema = z.object({
  form_template_id: id,
  url: z.string().trim().max(500).superRefine((v, ctx) => {
    const problema = revisarUrl(v);
    if (problema) ctx.addIssue({ code: 'custom', message: problema });
  }),
  formularios_web: z.array(nombreWeb).max(20).default([]),
  clave: z.string().trim().min(32, 'La clave necesita al menos 32 caracteres').max(200).optional(),
  activo: z.boolean(),
}).strict();
