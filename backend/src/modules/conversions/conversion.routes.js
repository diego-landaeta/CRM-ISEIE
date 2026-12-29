import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './conversion.controller.js';
import * as refundsCtrl from './refunds.controller.js';
import * as repartoCtrl from './reparto.controller.js';
import * as bajaCtrl from './baja-alumno.controller.js';
import * as adicionalesCtrl from './adicionales.controller.js';
import { ventaPorId, cuotaPorId, pagoPorId, devolucionPorId, prospectoPorId, puedeCrearEn } from './conversion.acceso.js';

const router = Router();

router.use(verifyToken);

// Quién puede tocar cada venta: por campus y, la gestora, solo las suyas. Ver conversion.acceso.js.
router.param('id', ventaPorId);
router.param('instId', cuotaPorId);
router.param('paymentId', pagoPorId);
router.param('refundId', devolucionPorId);
router.param('leadId', prospectoPorId);
// Mover un cobro a otra venta (CRM#1433/CRM-ISEIE#1024): la venta destino pasa
// por la misma guardia que cualquier otra venta.
router.param('destinoId', ventaPorId);

// Listado y detalle
router.get('/', puede('conversions.view'), ctrl.list);
router.get('/productos', puede('conversions.view'), ctrl.listProductos);
// Antes de /:id, o Express intentaria leer «cuotas» como un identificador.
router.get('/cuotas', puede('conversions.view'), ctrl.cuotas);
router.get('/filas', puede('conversions.view'), ctrl.filas);
// Ventas del mismo alumno y programa, para revisar (CRM#898). Quien puede editar ventas.
router.get('/posibles-repetidas', puede('conversions.edit'), ctrl.posiblesRepetidas);
// Fecha de inicio del curso (CRM#1036): qué productos la exigen (los formularios
// de venta) y las ventas ya hechas que la tienen pendiente (quien edita ventas).
router.get('/productos-con-curso', puede('conversions.view'), ctrl.productosConCursoMoodle);
router.get('/sin-fecha-inicio', puede('conversions.edit'), ctrl.sinFechaInicio);
router.get('/by-lead/:leadId', puede('conversions.view'), ctrl.listByLead);
router.get('/:id', puede('conversions.view'), ctrl.getById);

// Creacion
// Primero el permiso por acción (#423) y después la guarda de campus (#413): no se sustituyen, se suman.
router.post('/', puede('conversions.create'), puedeCrearEn, ctrl.create);

// Edicion
router.patch('/:id', puede('conversions.edit'), ctrl.update);

// Pagos parciales
router.post('/:id/payments', puede('conversions.cobros'), ctrl.addPayment);
// El gestor puede borrar pagos de leads asignados a él. Admin/superadmin siempre.
// Ownership se valida dentro del controller.
router.delete('/payments/:paymentId', puede('conversions.cobros'), ctrl.removePayment);
// Mover un cobro a otra venta, cuando se apuntó en la equivocada (CRM#1433/CRM-ISEIE#1024).
router.patch('/payments/:paymentId/mover/:destinoId', puede('conversions.cobros'), ctrl.movePayment);
router.get('/payments/:paymentId/buscar-destino', puede('conversions.cobros'), ctrl.buscarDestino);
router.patch('/payments/:paymentId/devolver-exceso', puede('conversions.cobros'), ctrl.refundExcess);

// Cuotas (CRM-183)
router.get('/:id/installments', puede('conversions.view'), ctrl.listInstallments);
// CRM#1338: qué documento sale al cobrar (antes de guardar) y cuál tiene cada cuota.
router.get('/:id/documento-al-cobrar', puede('conversions.cobros'), ctrl.documentoAlCobrarVenta);
router.get('/:id/documentos-cuotas', puede('conversions.view'), ctrl.documentosCuotasVenta);
router.post('/:id/installments/generate', puede('conversions.cobros'), ctrl.generateInstallments);
router.patch('/installments/:instId', puede('conversions.cobros'), ctrl.updateInstallment);
router.post('/installments/:instId/pay', puede('conversions.cobros'), ctrl.payInstallment);
// CRUD del pago ya hecho: editar (fecha/importe) o deshacer
router.patch('/installments/:instId/paid', puede('conversions.cobros'), ctrl.editPaidInstallment);
router.post('/installments/:instId/unpay', puede('conversions.cobros'), ctrl.unpayInstallment);
router.delete('/installments/:instId', puede('conversions.cobros'), ctrl.deleteInstallment);

// Devoluciones / refunds (fase de prueba)
// Reparto de la venta entre gestoras.
//
// Verlo: cualquiera que entre al CRM — la gestora tiene derecho a saber cómo se
// repartió su venta. Cambiarlo: SOLO admin y superadmin, y con `soloRoles` en
// vez de `roleGuard` a propósito: `roleGuard` deja pasar a `soporte` por un
// atajo interno, y esto mueve el mérito de una persona a otra.
router.get('/:id/reparto', puede('conversions.view'), repartoCtrl.get);
router.put('/:id/reparto', puede('conversions.reparto'), repartoCtrl.set);
router.delete('/:id/reparto', puede('conversions.reparto'), repartoCtrl.remove);

// Devoluciones / refunds (fase de prueba)
router.get('/:id/refunds', puede('conversions.view'), refundsCtrl.list);
router.post('/:id/refunds', puede('conversions.devoluciones'), refundsCtrl.create);
router.delete('/refunds/:refundId', puede('conversions.devoluciones'), refundsCtrl.remove);

// Baja o desistimiento del alumno (sobre CRM#1113): fecha, motivo y nota; se
// puede deshacer y queda en su historial. No anula facturas ni toca cobros,
// cuotas ni Moodle. Verla, quien ve la venta; darla o deshacerla, con su
// permiso (la gestora, solo en las suyas: `ventaPorId`).
// Adicionales de la venta: la Apostilla de La Haya (CRM#1298).
router.get('/:id/adicionales', puede('conversions.view'), adicionalesCtrl.listar);
router.post('/:id/adicionales', puede('conversions.edit'), adicionalesCtrl.anadir);
router.delete('/:id/adicionales/:itemId', puede('conversions.edit'), adicionalesCtrl.quitar);
router.post('/:id/adicionales/:itemId/cobro', puede('conversions.cobros'), adicionalesCtrl.cobrar);

router.get('/:id/baja', puede('conversions.view'), bajaCtrl.get);
router.put('/:id/baja', puede('conversions.baja_alumno'), bajaCtrl.set);
router.delete('/:id/baja', puede('conversions.baja_alumno'), bajaCtrl.remove);

// Eliminar conversión. Gestor solo si es dueña del lead. Requiere motivo.
// Ownership + log a lead_interactions se hace dentro del controller.
router.delete('/:id', puede('conversions.delete'), ctrl.remove);

export default router;
