import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Email no válido').transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1, 'Password requerido'),
});

// Las reglas de una contraseña nueva, las de «Establece tu contraseña». Las usa
// también el super admin al ponérsela a otro (#248): las mismas en todas partes.
export const contrasenaNueva = z
  .string()
  .min(8, 'Mínimo 8 caracteres')
  .max(200)
  .regex(/[A-Z]/, 'Debe contener al menos una mayuscula')
  .regex(/[0-9]/, 'Debe contener al menos un número');

export const setPasswordSchema = z.object({
  token: z.string().min(1, 'Token requerido'),
  password: contrasenaNueva,
  // Opcional: que las dos coincidan lo comprueba la pantalla. Si se exige y la
  // pantalla no la manda, cualquier contraseña da «Required» y, al octavo
  // intento, «Demasiados intentos» (ISEIE, 02/10, la invitación de Vlad).
  // Si viene, tiene que coincidir.
  confirmPassword: z.string().optional(),
}).refine((data) => data.confirmPassword === undefined || data.password === data.confirmPassword, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmPassword'],
});

// Cambio de contrasena por el propio usuario (sesion activa).
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Contraseña actual requerida'),
  newPassword: z
    .string()
    .min(8, 'Mínimo 8 caracteres')
    .regex(/[A-Z]/, 'Debe contener al menos una mayuscula')
    .regex(/[0-9]/, 'Debe contener al menos un número'),
  confirmPassword: z.string().min(1, 'Confirmacion requerida'),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmPassword'],
}).refine((data) => data.newPassword !== data.currentPassword, {
  message: 'La nueva contraseña debe ser distinta a la actual',
  path: ['newPassword'],
});

// Auto-actualizacion del propio perfil (nombre solamente; email no cambiable).
export const updateMyProfileSchema = z.object({
  nombre: z.string().min(2, 'Nombre muy corto').max(200),
});

// El propio correo (#246; con código desde el #197, gemela de CRM#211) va en
// dos pasos. Primero se pide el código, con la contraseña actual; luego se
// confirma con el código que llegó a la dirección nueva.
export const pedirCodigoCorreoSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo no válido').max(255),
  password: z.string().min(1, 'Falta tu contraseña actual').max(200),
});
export const updateMyEmailSchema = z.object({
  codigo: z.string().trim().regex(/^\d{6}$/, 'El código son 6 cifras'),
});
/**
 * Lo unico que se pide para recuperar: el correo (#37).
 *
 * Que el formato sea invalido SI se contesta con un 400 — eso no delata a
 * nadie, porque «pepe@» no es la direccion de ningun empleado. Lo que no se
 * puede contestar distinto es un correo bien formado que no existe.
 */
export const olvidoSchema = z.object({
  // trim ANTES de validar (« a@b.com » no es un error) y tope de 254, el maximo
  // de una direccion: sin el, el cuerpo podia traer un «correo» de megas.
  email: z.string().trim().max(254, 'Email no válido').email('Email no válido').transform((v) => v.toLowerCase()),
});
