import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { projectAccess } from '../../shared/middleware/projectAccess.js';
import * as ctrl from './automatizaciones.controller.js';

const router = Router();
router.use(verifyToken);

// Siempre de un campus de quien pide (`?projectId=`): el modelo filtra por él.
router.get('/', puede('automatizaciones.view'), projectAccess, ctrl.listar);
router.get('/:id/ejecuciones', puede('automatizaciones.view'), projectAccess, ctrl.ejecuciones);
router.get('/:id/simular', puede('automatizaciones.view'), projectAccess, ctrl.simular);
router.post('/', puede('automatizaciones.edit'), projectAccess, ctrl.crear);
router.patch('/:id', puede('automatizaciones.edit'), projectAccess, ctrl.cambiar);
router.delete('/:id', puede('automatizaciones.edit'), projectAccess, ctrl.borrar);
router.post('/ejecuciones/:ejecucionId/reintentar', puede('automatizaciones.edit'), projectAccess, ctrl.reintentar);

export default router;
