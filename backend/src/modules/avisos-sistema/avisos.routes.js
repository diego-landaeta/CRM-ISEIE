import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './avisos.controller.js';

const router = Router();
router.use(verifyToken);

// A quién llegan los avisos del sistema y la lista blanca de pruebas, desde
// la pantalla (gemela de CRM#1275): de serie, solo super admin.
router.get('/', puede('avisos_sistema.view'), ctrl.verAvisos);
router.put('/', puede('avisos_sistema.edit'), ctrl.guardarAvisos);

export default router;