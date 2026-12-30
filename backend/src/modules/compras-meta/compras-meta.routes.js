import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './compras-meta.controller.js';

// Las compras cobradas, a Meta. El campus lo comprueba el controlador.
const router = Router();
router.use(verifyToken);
router.use(puede('compras_meta.gestionar'));

router.get('/:projectId', ctrl.ver);
router.put('/:projectId/ajustes', ctrl.guardar);
router.post('/:projectId/prueba', ctrl.probar);
router.post('/:projectId/reenviar', ctrl.reenviar);

export default router;
