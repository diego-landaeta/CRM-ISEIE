import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './tareas-programadas.controller.js';

// Configuración › Módulos y tareas programadas (#1276). De serie, solo el super admin.
const router = Router();
router.use(verifyToken);
router.get('/', puede('tareas_programadas.view'), ctrl.listar);
// Los módulos (segunda parte): antes que `/:nombre`.
router.patch('/modulos/:clave', puede('tareas_programadas.edit'), ctrl.cambiarModulo);
router.patch('/:nombre', puede('tareas_programadas.edit'), ctrl.cambiar);

export default router;
