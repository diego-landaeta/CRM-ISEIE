import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { AppError } from '../../shared/utils/AppError.js';
import { horasActivas } from './interruptor.js';
import { conClaveDeHoras } from './horas.auth.js';
import { MAX_IMAGEN } from './horas.service.js';
import * as ctrl from './horas.controller.js';
import { bajarInstalador } from './horas.instalador.js';

/**
 * Control de horas propio (#1329). Todo detrás de HORAS_ACTIVO: apagado, 404.
 *
 *   horas.fichar      usar el contador (rutas /contador, con la clave del equipo),
 *                     sus tareas y sus capturas
 *   horas.view        ver las horas de las personas de sus empresas
 *   horas.capturas    ver las capturas de esas personas
 *   horas.configurar  los ajustes y la tarifa de cada persona
 */
function comprobarInterruptor(_req, _res, next) {
  if (!horasActivas()) return next(new AppError('No encontrado', 404, 'NOT_FOUND'));
  next();
}

// El cuerpo de una captura se lee en bruto, antes del JSON general (app.js). Lo
// que no cabe sale como 422 para que el contador lo aparte y no lo reintente.
export const cuerpoDeCaptura = [
  express.raw({ type: () => true, limit: MAX_IMAGEN }),
  (err, _req, _res, next) => next(err?.type === 'entity.too.large'
    ? new AppError('Imagen demasiado grande.', 422, 'IMAGEN_GRANDE') : err),
];

const router = Router();

// ── El contador ────────────────────────────────────────────────────────────
// Mismo freno que el login de la web: 10 fallos cada 15 minutos por IP.
const entrarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Demasiados intentos. Intenta de nuevo en 15 minutos.', code: 'RATE_LIMITED' },
});
const contador = [comprobarInterruptor, conClaveDeHoras];
router.post('/contador/entrar', comprobarInterruptor, entrarLimiter, ctrl.entrar);
router.post('/contador/salir', ...contador, ctrl.salir);
router.get('/contador/estado', ...contador, ctrl.estado);
router.post('/contador/aceptar', ...contador, ctrl.aceptar);
router.post('/contador/tramo', ...contador, ctrl.tramo);
router.put('/contador/captura/:id', ...contador, ctrl.captura);
router.get('/contador/tareas', ...contador, ctrl.misTareas);
router.post('/contador/tareas', ...contador, ctrl.crearTarea);
router.patch('/contador/tareas/:id', ...contador, ctrl.cambiarTarea);
router.delete('/contador/tareas/:id', ...contador, ctrl.quitarTarea);

// El programa lo baja el navegador: sin sesión, con la firma que da /instaladores.
router.get('/instalador/:sistema', comprobarInterruptor, bajarInstalador);

// ── Con sesión del CRM ─────────────────────────────────────────────────────
router.get('/tramos', verifyToken, puede('horas.view', 'horas.fichar'), comprobarInterruptor, ctrl.tramos);
router.get('/instaladores', verifyToken, puede('horas.fichar'), comprobarInterruptor, ctrl.instaladores);
router.get('/tareas', verifyToken, puede('horas.view', 'horas.fichar'), comprobarInterruptor, ctrl.tareas);
router.get('/tareas/proyectos', verifyToken, puede('horas.fichar'), comprobarInterruptor, ctrl.proyectos);
router.post('/tareas', verifyToken, puede('horas.fichar'), comprobarInterruptor, ctrl.crearTarea);
router.patch('/tareas/:id', verifyToken, puede('horas.fichar'), comprobarInterruptor, ctrl.cambiarTarea);
router.delete('/tareas/:id', verifyToken, puede('horas.fichar'), comprobarInterruptor, ctrl.quitarTarea);
router.get('/capturas', verifyToken, puede('horas.capturas', 'horas.fichar'), comprobarInterruptor, ctrl.capturas);
router.get('/capturas/:id/imagen', verifyToken, puede('horas.capturas', 'horas.fichar'), comprobarInterruptor, ctrl.imagen);
router.get('/equipo', verifyToken, puede('horas.view'), comprobarInterruptor, ctrl.equipo);
router.get('/equipo/excel', verifyToken, puede('horas.view'), comprobarInterruptor, ctrl.equipoExcel);
router.get('/ahora', verifyToken, puede('horas.view'), comprobarInterruptor, ctrl.ahora);
router.get('/borrado/ensayo', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.ensayoDeBorrado);
router.get('/ajustes', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.ajustes);
router.put('/ajustes', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.guardarAjustes);
router.get('/ajustes/personas', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.personas);
router.get('/ajustes/personas/:userId', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.ajustesDePersona);
router.put('/ajustes/personas/:userId', verifyToken, puede('horas.configurar'), comprobarInterruptor, ctrl.guardarAjustesDePersona);

export default router;
