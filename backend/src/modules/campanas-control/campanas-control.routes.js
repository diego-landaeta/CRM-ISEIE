import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './campanas-control.controller.js';

// Pausar y activar campañas de Meta y de Google Ads. El campus lo comprueba el
// controlador (`exigirCampusSuyo`). Montado en /api/campanas-control.
const router = Router();
router.use(verifyToken);

router.get('/:projectId', puede('campanas_control.cambiar'), ctrl.ver);
router.put('/:projectId/ajustes', puede('campanas_control.ajustes'), ctrl.guardarAjustes);
router.post('/:projectId/cambios', puede('campanas_control.cambiar'), ctrl.cambiar);

export default router;
