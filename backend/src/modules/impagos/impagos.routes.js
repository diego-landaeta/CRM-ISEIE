import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './impagos.controller.js';

// Impago: aviso, suspensión en Moodle y reactivación (CRM-ISEIE#1028, gemela de CRM#1439). Montado en /api/impagos.
const router = Router();
router.use(verifyToken);

router.get('/resumen', puede('impagos.view'), ctrl.resumen);
router.get('/ajustes', puede('impagos.view'), ctrl.verAjustes);
router.put('/ajustes/:projectId', puede('impagos.ajustes'), ctrl.guardarAjustes);
router.get('/ajustes/:projectId/correo', puede('impagos.view'), ctrl.verCorreo);
router.get('/ficha/:leadId', puede('leads.view'), ctrl.verFicha);
router.post('/cuotas/:id/acuerdo', puede('impagos.acuerdo'), ctrl.acordar);
router.delete('/cuotas/:id/acuerdo', puede('impagos.acuerdo'), ctrl.quitarAcuerdo);
router.post('/cuotas/:id/revisar', puede('impagos.gestionar'), ctrl.revisarOtraVez);
router.post('/cuotas/:id/suspender', puede('impagos.gestionar'), ctrl.suspenderAhora);

export default router;
