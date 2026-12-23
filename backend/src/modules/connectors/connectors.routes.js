import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './connectors.controller.js';
import { estado as estadoLecturaMensajes, control as controlLecturaMensajes } from './lectura-mensajes.js';

const router = Router();
router.use(verifyToken);
// `soloRoles` y no `roleGuard`: roleGuard deja pasar tambien a soporte, y
// Conectores es solo de admin y super admin (Diego, 29/09).

router.get('/', puede('connectors.view'), ctrl.list);
// Conexión → Lectura de mensajes con IA: cómo va el Claude de cada empresa (los chats de WhatsApp).
router.get('/lectura-mensajes', puede('connectors.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await estadoLecturaMensajes(req.user) }); } catch (err) { next(err); }
});
// Quién lo ha pedido: lo de otras personas, así que con el permiso de la Actividad del MCP.
router.get('/lectura-mensajes/:empresaId/control', puede('mcp.administrar'), async (req, res, next) => {
  try { res.json({ success: true, data: await controlLecturaMensajes(req.user, Number(req.params.empresaId)) }); } catch (err) { next(err); }
});
// «Servidor MCP»: tu URL para Claude en ese conector (una nueva revoca la anterior).
router.post('/:id/mcp-url', puede('connectors.edit'), ctrl.mcpUrl);
router.get('/:id', puede('connectors.view'), ctrl.getById);
router.post('/', puede('connectors.create'), ctrl.create);
router.patch('/:id', puede('connectors.edit'), ctrl.update);
router.delete('/:id', puede('connectors.delete'), ctrl.remove);

router.post('/:id/preview', puede('connectors.edit'), ctrl.preview);
router.post('/:id/import', puede('connectors.edit'), ctrl.runImport);

export default router;
