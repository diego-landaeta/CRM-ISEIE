import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { projectAccess } from '../../shared/middleware/projectAccess.js';
import * as ctrl from './revision-formularios.controller.js';

const router = Router();
router.use(verifyToken);

// Con el permiso de editar formularios y siempre de un campus de quien pide (`?projectId=`).
router.get('/', puede('forms.edit'), projectAccess, ctrl.ver);
router.post('/revisar', puede('forms.edit'), projectAccess, ctrl.revisar);
router.post('/exclusiones', puede('forms.edit'), projectAccess, ctrl.excluir);
router.delete('/exclusiones/:id', puede('forms.edit'), projectAccess, ctrl.quitarExclusion);
router.put('/cruce', puede('forms.edit'), projectAccess, ctrl.guardarCruce);

export default router;
