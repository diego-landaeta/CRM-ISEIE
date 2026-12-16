import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './credentials.controller.js';

const router = Router();
router.use(verifyToken);

// ISEIE (#230): las claves de servicios son de «Ver claves» y «Guardar claves»
// (de serie, soporte; el superadmin lo tiene todo). Antes, el roleGuard de superadmin,
// que dejaba pasar también a soporte por el atajo: los mismos.
router.get('/', puede('credentials.view'), ctrl.list);
// Qué clave de IA se usa (campus, global o servidor), sin enseñarla (CRM#893).
router.get('/ia', puede('credentials.view'), ctrl.iaEnUso);
// CRM-ISEIE#894: los huecos entre producción y pruebas, y quién ha tocado qué.
router.get('/paridad', puede('credentials.view'), ctrl.paridad);
router.get('/registro', puede('credentials.view'), ctrl.registro);
router.post('/', puede('credentials.edit'), ctrl.upsert);
router.post('/:id/test', puede('credentials.edit'), ctrl.test);
// CRM-ISEIE#894: ver el valor entero es de soporte (`credentials.revelar`), no de `edit`.
router.get('/:id/revelar', puede('credentials.revelar'), ctrl.revelar);
router.delete('/:id', puede('credentials.edit'), ctrl.remove);

export default router;

