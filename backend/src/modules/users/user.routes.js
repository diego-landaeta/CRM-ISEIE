import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { uploadImage } from '../../shared/middleware/upload.js';
import * as userController from './user.controller.js';
import * as viewsController from './user.views.controller.js';
import * as availabilityController from './availability.controller.js';
import * as moodleController from './user.moodle.controller.js';

const router = Router();

// GET avatar es publico (sin auth, para que se cargue en <img>)
router.get('/:id/avatar', userController.getAvatar);

router.use(verifyToken);

// POST/DELETE avatar: usuario puede modificar el suyo, superadmin cualquiera (logica en controller)
router.post('/:id/avatar', uploadImage, userController.uploadAvatar);
router.delete('/:id/avatar', userController.deleteAvatar);

// Vistas personales (CRM-301): usuario o superadmin
router.get('/:id/views', viewsController.getViews);
router.patch('/:id/views', viewsController.setViews);

// Los avisos por correo de UNO MISMO. Sin roleGuard a proposito: cada persona
// gestiona los suyos, y el usuario sale del testigo de sesion — nadie puede
// tocar los de otro aunque acierte el identificador. Tarea #28.
router.get('/mis-avisos', userController.misAvisos);
router.patch('/mis-avisos', userController.cambiarMiAviso);

// Resto admin/superadmin

// Con «Ver a su equipo» (la líder de equipo, CRM#1105 / ISEIE#761) y sin «Ver usuarios»: solo su equipo.
router.get('/', puede('users.view', 'equipos.su_equipo'), userController.list);
// El buscador (Ctrl K, gemela de CRM#591). Antes que `/:id`, o «buscar» se leería como un id.
router.get('/buscar', puede('users.view'), userController.buscar);
// Qué roles puede dar quien da de alta (gemela de CRM#644). El mismo permiso que el alta, y antes que `/:id`.
router.get('/roles-asignables', puede('users.create'), userController.rolesAsignables);
router.get('/activity-log', puede('users.view'), userController.activityLog);

// Disponibilidad (rutas con path fijo antes de las que tienen :id)
// Quién tiene el correo bloqueado en Brevo (migración 290). Antes que `/:id`.
router.get('/brevo-bloqueos', puede('users.view'), userController.brevoBloqueos);
router.get('/availability', puede('users.view'), availabilityController.listAvailability);
router.delete('/availability-blocks/:blockId', puede('users.edit'), availabilityController.deleteBlock);
router.get('/ya-no-trabajan', availabilityController.listYaNoTrabajan);

router.get('/:id', puede('users.view'), userController.getById);
router.post('/', puede('users.create'), userController.create);
router.patch('/:id', puede('users.edit'), userController.update);
router.delete('/:id', puede('users.delete'), userController.deactivate);
router.patch('/:id/reactivate', puede('users.edit'), userController.reactivate);
router.patch('/:id/password', puede('users.contrasena'), userController.setPassword);
// Antes de cambiar un correo, el aviso de Make (#248).
router.get('/:id/aviso-correo', puede('users.aviso_correo'), userController.avisoCorreo);
// El cambio de correo pendiente y su historial, en la ficha (#833, gemela de CRM#1199). Nunca el código.
router.get('/:id/cambios-de-correo', puede('users.cambios_correo'), userController.cambiosDeCorreo);
router.post('/:id/cambios-de-correo/anular', puede('users.cambios_correo'), userController.anularCambioDeCorreo);
// «Desbloquear en Brevo»: solo superadmin y admin (catálogo).
router.delete('/:id/brevo-bloqueo', puede('users.brevo_desbloquear'), userController.desbloquearBrevo);
router.patch('/:id/availability', puede('users.edit'), availabilityController.setAvailability);
router.patch('/:id/ya-no-trabaja', puede('users.edit'), availabilityController.setYaNoTrabaja);
router.get('/:id/availability-blocks', puede('users.view'), availabilityController.listBlocks);
// El equipo comercial de una administradora (09/11/2026, migración 274).
router.get('/:id/equipo-comercial', puede('users.view'), userController.getEquipoComercial);
router.put('/:id/equipo-comercial', puede('equipos.gestionar'), userController.setEquipoComercial);
// Su cuenta de Moodle en cada campus conectado, desde la ficha (CRM-ISEIE#882): para quien use «Mi campus».
router.get('/:id/moodle-campus', puede('users.edit'), moodleController.ver);
router.get('/:id/moodle-campus/:projectId/buscar-cuenta', puede('users.edit'), moodleController.buscarCuenta);
router.get('/:id/moodle-campus/:projectId/buscar-cuentas', puede('users.edit'), moodleController.buscarCuentas);
router.post('/:id/moodle-campus/:projectId/responder', puede('users.edit'), moodleController.responder);
router.post('/:id/moodle-campus/:projectId/vincular', puede('users.edit'), moodleController.vincular);
router.post('/:id/moodle-campus/:projectId/desvincular', puede('users.edit'), moodleController.desvincular);
router.post('/:id/availability-blocks', puede('users.edit'), availabilityController.createBlock);

export default router;
