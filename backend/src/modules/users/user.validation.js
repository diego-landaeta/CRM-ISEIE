import { z } from 'zod';
import { contrasenaNueva } from '../auth/auth.validation.js';

// El correo de otro, solo el super admin (#248). Igual que al crear: sin
// espacios y en minúsculas.
export const correoSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.string().email('Email no válido').max(255)
);

const projectAssignmentSchema = z.object({
  projectId: z.number().int().positive(),
  recibeLeads: z.boolean().optional().default(false),
});

// Las empresas enteras de un admin (#220): ids de `invoice_issuers`, la sociedad
// emisora de cada campus. Que existan lo mira el servicio contra la base.
const empresaIdsSchema = z.array(z.number().int().positive()).max(50).optional();

const tieneCampus = (d) => d.projectIds?.length > 0 || d.projects?.length > 0;

// Los roles que se dan desde Usuarios (el superadmin no: se pone a mano). La
// líder de equipo (CRM#1105 / ISEIE#761): lo de una gestora y lo de su equipo comercial.
const ROLES_QUE_SE_DAN = ['admin', 'gestor', 'lider_equipo', 'soporte', 'tutor', 'colaborador', 'tutor_redactor'];

/**
 * Quién puede tener una empresa entera: el admin (#220, con sus campus) y el
 * colaborador —rol principal o añadido— (Diego, 26/10/2026: el equipo de
 * desarrollo va por empresa en Tareas; al colaborador no se le dan campus).
 */
export const puedeTenerEmpresa = (role, rolesExtra = []) =>
  role === 'admin' || role === 'colaborador' || (rolesExtra || []).includes('colaborador');

export const createUserSchema = z.object({
  nombre: z.string().min(2, 'Nombre mínimo 2 caracteres').max(200),
  email: z.string().email('Email no válido').transform((v) => v.toLowerCase().trim()),
  role: z.enum(ROLES_QUE_SE_DAN, { message: 'Rol debe ser admin, gestor, líder de equipo, soporte, tutor, colaborador o tutor redactor' }),
  // Roles de MAS. Superadmin no cabe: un rol añadido no puede dar acceso total.
  roles_extra: z.array(z.enum(ROLES_QUE_SE_DAN)).optional(),
  // Legacy: lista de ids (recibe_leads queda en false).
  projectIds: z.array(z.number().int().positive()).optional().default([]),
  // Nuevo: lista con flag recibe_leads por proyecto.
  projects: z.array(projectAssignmentSchema).optional(),
  // Empresas ENTERAS de un admin, también los campus que se creen (#220). Solo
  // las da el super admin: lo comprueba el controlador.
  empresaIds: empresaIdsSchema,
  // #694: sus excepciones de permisos, ya en el alta: `{ 'clave.accion': true | false }`.
  // Las comprueba el controlador con las reglas de la ficha.
  excepciones: z.record(z.boolean()).optional(),
}).refine(
  (d) => !['gestor', 'lider_equipo'].includes(d.role) || tieneCampus(d),
  {
    message: 'Una gestora sin campus no ve nada: elige al menos uno',
    path: ['projectIds'],
  }
).refine(
  (d) => d.role !== 'admin' || tieneCampus(d) || d.empresaIds?.length > 0,
  {
    message: 'Un admin sin campus ni empresa no ve nada: marca un campus o una empresa entera',
    path: ['projectIds'],
  }
).refine(
  (d) => !(d.empresaIds?.length > 0) || puedeTenerEmpresa(d.role, d.roles_extra),
  {
    message: 'Solo un admin o un colaborador pueden tener una empresa entera',
    path: ['empresaIds'],
  }
);

/*
 * EL MINIMO DE CAMPUS, Y POR QUE NO ES PARA TODOS (#220, como en MultiCRM)
 *
 * Aqui se podia dar de alta un admin o una gestora sin ningun campus: el alta
 * parecia buena y la persona entraba a un CRM vacio, con 403 en cada pantalla
 * (`projectAccess` mira `user_projects`). Lo decide el rol:
 *
 *   admin    -> un campus o una empresa entera (Diego, 10/10: «mayormente los
 *               admin son por empresa»): con la empresa le llegan los de hoy y
 *               los que se creen despues.
 *   gestor   -> al menos un campus. Sin el, ni ve prospectos ni entra en el
 *               reparto.
 *   soporte  -> sin minimo: `projectAccess` le deja pasar sin mirar.
 *   tutor    -> se da de alta por `tutor.controller.js`, sin este esquema.
 */

// Los permisos acotados de facturacion y colaboraciones.
//
// Existian en la base y se comprobaban en el codigo, pero NO se podian dar desde
// ninguna pantalla: este esquema no los admitia. Por eso Ana Comercial llevaba
// desde su alta sin poder cambiar la fecha de una factura — no fue una decision,
// es que no habia forma de marcarselo ni de ver que le faltaba.
//
// Van aparte del rol a proposito: ser `gestor` no basta para decidir quien
// factura. Vanessa lo es y no debe.
export const updateUserSchema = z.object({
  nombre: z.string().min(2).max(200).optional(),
  // Solo lo acepta el super admin (lo comprueba el controlador): #248.
  email: correoSchema.optional(),
  // Con el correo nuevo, mandarle el enlace para poner contraseña allí (#246).
  // A un tutor no le sale nada mientras siga el freno.
  reenviarEnlace: z.boolean().optional(),
  role: z.enum(ROLES_QUE_SE_DAN).optional(),
  roles_extra: z.array(z.enum(ROLES_QUE_SE_DAN)).optional(),
  // «Se dedica solo a colaboraciones»: no da permisos (eso es «Gestionar
  // colaboraciones»), cambia lo que le toca: no entra en el reparto ni en las
  // listas de gestoras.
  gestor_colaboraciones: z.boolean().optional(),
  // factura_manager, editar_fechas_factura y usa_whatsapp ya no se guardan
  // aquí (#423): son permisos del catálogo y se dan en su ficha, con su
  // registro. Si llegan, se ignoran.
  projectIds: z.array(z.number().int().positive()).optional(),
  projects: z.array(projectAssignmentSchema).optional(),
  // Las empresas enteras (#220). Una lista vacía las quita; sus campus se quedan.
  empresaIds: empresaIdsSchema,
  // Teléfono del gestor (WhatsApp): usado por el widget y para contacto.
  whatsapp_phone: z.string().max(30).nullable().optional().or(z.literal('')),
  whatsapp_display_name: z.string().max(120).nullable().optional().or(z.literal('')),
});

// Reset de contraseña por un superadmin (no requiere la contraseña actual).
// #248: las mismas reglas que «Establece tu contraseña», y repetida.
export const adminSetPasswordSchema = z.object({
  password: contrasenaNueva,
  confirmPassword: z.string().min(1, 'Repite la contraseña'),
}).refine((d) => d.password === d.confirmPassword, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmPassword'],
});

// El buscador (Ctrl K, gemela de CRM#591): por nombre o correo, pocos resultados.
export const buscarUsersSchema = z.object({
  q: z.string().trim().min(2, 'Escribe al menos dos letras').max(100),
  projectIds: z.string().optional().transform((v) => (v ? v.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0) : null)),
  limit: z.coerce.number().int().positive().max(10).default(5),
});

export const listUsersSchema = z.object({
  active: z.enum(['true', 'false']).optional(),
  role: z.enum(['superadmin', ...ROLES_QUE_SE_DAN]).optional(),
  projectId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  // La pantalla de Usuarios los pide expresamente; el resto de listas no.
  incluirTodos: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
  // Los desplegables de gestora (Prospectos, Ventas, la Cola, Reasignar…):
  // a quien lleva un equipo comercial, solo ella y su equipo (QA del 09/11/2026).
  // A los demás no les cambia nada.
  alcance: z.enum(['comercial']).optional(),
});

// El registro de «Actividad». Un `userId` que no es número era un 500 de
// Postgres; ahora es un 400.
export const activityLogSchema = z.object({
  userId: z.coerce.number().int().positive().optional(),
  action: z.string().trim().max(100).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

// El equipo comercial de una administradora (09/11/2026, migración 274): la
// lista entera de gestoras que lleva. Vacía = sin equipo (ve como siempre).
export const equipoComercialSchema = z.object({
  gestoraIds: z.array(z.number().int().positive(), {
    required_error: 'Falta la lista de gestoras (gestoraIds)',
    invalid_type_error: 'gestoraIds tiene que ser una lista de números',
  }).max(200, 'Demasiadas gestoras'),
}).strict();
