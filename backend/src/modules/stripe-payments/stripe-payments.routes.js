import { Router, raw } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './stripe-payments.controller.js';
import * as disputas from './disputas.controller.js';
import * as conciliacion from './conciliacion.controller.js';
import * as cuotaDelCobro from './cuota-del-cobro.controller.js';
import { projectAccess } from '../../shared/middleware/projectAccess.js';

// Router autenticado (montado en /api/stripe-payments)
const router = Router();
router.use(verifyToken);

// Consultar y sincronizar: tambien las gestoras. Necesitan ver el correo del
// cargo para poder ponerlo en la ficha del cliente, y despues sincronizar para
// que el match se haga solo.
router.get('/', puede('stripe.view'), ctrl.list);
router.get('/stats', puede('stripe.view'), ctrl.stats);
// Solo los campus de quien lo pide (#428): antes el projectId del cuerpo iba tal cual.
router.post('/sync', puede('stripe.view'), projectAccess, ctrl.sync);
// Disputas (#396): solo lectura, admin y super admin (y soporte), cada uno en sus
// campus. Antes de `/:id`: con el comodin por delante, `/disputas` se leeria
// como el cargo con id «disputas».
router.get('/disputas', puede('stripe.edit'), disputas.listar);
router.post('/disputas/sincronizar', puede('stripe.edit'), projectAccess, disputas.sincronizar);
// CRM#1437 / ISEIE#1026: a quién más va el correo (dirección) y, en cada disputa, responsable, notas y «respondida».
router.get('/disputas/ajustes', puede('stripe.edit'), disputas.verAjustes);
router.put('/disputas/ajustes', puede('stripe.avisos_disputas'), disputas.guardarAjustes);
router.get('/disputas/:id', puede('stripe.edit'), disputas.detalle);
router.patch('/disputas/:id', puede('stripe.edit'), disputas.gestionar);
router.post('/disputas/:id/notas', puede('stripe.edit'), disputas.anotar);
// Finanzas › Conciliación › Cargos de Stripe (CRM#906): los cobrados sin cobro en el
// CRM, con su cobro candidato. Misma clave que «Asociar», cada uno en sus campus.
// También antes de `/:id`.
router.get('/conciliacion', puede('stripe.edit'), conciliacion.listar);
router.get('/conciliacion/opciones', puede('stripe.edit'), projectAccess, conciliacion.opciones);
router.post('/conciliacion/enlazar-seguros', puede('stripe.edit'), projectAccess, conciliacion.enlazarSeguros);
// CRM#1438: la tolerancia con la que un cobro salda su cuota (ver: quien ve
// Stripe; cambiar: quien asocia pagos), los «otros pagadores» de una ficha y los
// pagos que parecen de ella (el aviso a la comercial). También antes de `/:id`.
router.get('/cobros-ajustes', puede('stripe.view'), cuotaDelCobro.verAjustes);
router.put('/cobros-ajustes', puede('stripe.edit'), cuotaDelCobro.guardarAjustes);
router.get('/ficha/:id/pagadores', puede('leads.view'), cuotaDelCobro.verPagadores);
router.post('/ficha/:id/pagadores', puede('leads.edit'), cuotaDelCobro.anadirPagador);
router.delete('/ficha/:id/pagadores/:pagadorId', puede('leads.edit'), cuotaDelCobro.quitarPagador);
router.post('/:id/apuntar-sugerido', puede('stripe.apuntar_sugerido'), cuotaDelCobro.apuntarSugerido);
router.post('/:id/no-es-suyo', puede('stripe.apuntar_sugerido'), cuotaDelCobro.noEsSuyo);
// Cargos sueltos y cobros sin cargo de una venta, para enlazarlos (CRM#888).
router.get('/de-la-venta/:conversionId', puede('stripe.edit'), ctrl.deLaVenta);
router.get('/:id', puede('stripe.view'), ctrl.getOne);

// Asociar o desasociar a mano y decidir disputas: solo admin y superadmin.
// Una asociacion manual mueve dinero de sitio y emite factura.
router.post('/:id/link', puede('stripe.edit'), ctrl.link);
router.delete('/:id/link', puede('stripe.edit'), ctrl.unlink);
// Crear la venta desde un cargo sin venta (CRM#906). La misma clave que «Asociar»,
// que ya apunta cobros en ventas: crear la venta es el mismo paso con una venta nueva.
router.post('/:id/crear-venta', puede('stripe.edit'), conciliacion.crearVenta);
router.patch('/:id/dispute', puede('stripe.edit'), ctrl.updateDispute);

// Router publico para webhook (montado en /api/stripe-webhook)
// Recibe raw body para poder verificar firma.
const publicRouter = Router();
publicRouter.post(
  '/:projectId',
  raw({ type: 'application/json', limit: '2mb' }),
  function guardarCuerpoCrudo(req, _res, next) { req.rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''; next(); },
  ctrl.webhook
);

export default router;
export { publicRouter };
