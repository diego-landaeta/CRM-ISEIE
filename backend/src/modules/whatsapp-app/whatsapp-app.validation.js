import { z } from 'zod';

/**
 * Lo que manda la app de escritorio (CRM#1572). Los mensajes van tal cual los da
 * Baileys (la misma librería que usa Evolution por dentro), así que el CRM los
 * lee con el mismo código que el historial del servidor (`chat.service.recibir`).
 */

// Un lote cabe en el tope general de 5 MB: los archivos van aparte.
export const MAX_MENSAJES_POR_LOTE = 500;

const clave = z.object({
  id: z.string().min(1).max(120),
  remoteJid: z.string().min(3).max(120),
  fromMe: z.boolean().optional(),
  participant: z.string().max(120).nullish(),
  participantAlt: z.string().max(120).nullish(),
  remoteJidAlt: z.string().max(120).nullish(),
}).passthrough();

export const mensajeSchema = z.object({
  key: clave,
  message: z.record(z.string(), z.unknown()).nullish(),
  pushName: z.string().max(200).nullish(),
  messageTimestamp: z.union([z.number(), z.string().regex(/^\d{1,13}$/)]),
  groupSubject: z.string().max(200).nullish(),
}).passthrough();

export const loteSchema = z.object({
  mensajes: z.array(mensajeSchema).min(1).max(MAX_MENSAJES_POR_LOTE),
});

export const latidoSchema = z.object({
  version: z.string().max(20).nullish(),
  equipo: z.string().max(120).nullish(),
  vinculada: z.boolean(),
  numero: z.string().max(30).nullish(),
  error: z.string().max(1000).nullish(),
});

export const finEnvioSchema = z.object({
  mensajes: z.number().int().min(0).max(10_000_000),
  archivos: z.number().int().min(0).max(10_000_000),
});

export const adjuntoQuerySchema = z.object({
  waId: z.string().min(1).max(120),
  jid: z.string().min(3).max(120),
  nombre: z.string().max(255).optional(),
});

export const sinArchivoSchema = z.object({
  waId: z.string().min(1).max(120),
  jid: z.string().min(3).max(120),
  motivo: z.enum(['demasiado_grande', 'no_se_pudo_bajar']),
});

/** Entrar desde la app con el usuario del CRM. La contraseña no se guarda en ningún sitio. */
export const entrarSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo no válido').max(255),
  password: z.string().min(1, 'Falta la contraseña').max(200),
});

export const generarClaveSchema = z.object({
  // El aviso de que sus chats de trabajo se guardan y se evalúan, aceptado.
  enterado: z.literal(true),
});
