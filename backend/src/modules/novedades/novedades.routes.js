import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './novedades.controller.js';

const router = Router();
router.use(verifyToken);
// Leerlas y bajar el PDF: todo el equipo.
router.get('/', puede('novedades.view'), ctrl.listar);
router.get('/:version/pdf', puede('novedades.view'), ctrl.pdf);
// Mandarlas: solo quien dirige el CRM.
router.get('/:version/envios', puede('novedades.envios'), ctrl.envios);
router.post('/:version/enviar', puede('novedades.enviar'), ctrl.enviar);
// Lo mismo que mandar al equipo (CRM-ISEIE#1007): elegir destinatarias y mandárselo.
router.get('/:version/gestoras', puede('novedades.enviar'), ctrl.gestoras);
router.post('/:version/gestoras/preview', puede('novedades.enviar'), ctrl.previsualizarGestoras);
router.post('/:version/gestoras/enviar', puede('novedades.enviar'), ctrl.enviarGestoras);

export default router;
