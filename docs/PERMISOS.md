# Permisos del CRM

> **Generado** con `npm run permisos:inventario` (backend). No se edita a mano:
> sale de recorrer los routers de cada módulo (`modules/permissions/inventario/rutas.js`)
> y de las comprobaciones a mano apuntadas en `inventario/manuales.js`. Una prueba
> falla si el código cambia y esto no.

1170 rutas en 83 módulos, y 37 acciones con condición dentro de una ruta.
Ningún guardia sin clasificar.

**Cómo leerlo.** «Qué la protegía» es lo que había en el código antes de #423 (congelado en `inventario/antes-423.json`): `roleGuard` dejaba pasar
además a superadmin y a soporte; `soloRoles` no. «Quién podía» lo calcula
la copia congelada de esas reglas (`inventario/legado.js`) para cada rol, sin casillas
ni excepciones, y dice qué casilla abre la puerta a quien no entra por su rol. El
alcance —qué campus, qué prospectos— no cambia quién entra y va al final.
«Permiso» es la clave del catálogo que pide la ruta (el catálogo entero, más abajo).

# Inventario: cada ruta y cada acción

## accounting

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| dashboard | `GET /api/accounting/dashboard` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounting.view` |
| receivable | `GET /api/accounting/receivable` | sesión · roleGuard(admin, superadmin, soporte, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `accounting.por_cobrar` |

## accounts-payable

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/accounts-payable/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.view` |
| stats | `GET /api/accounts-payable/stats` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.view` |
| getOne | `GET /api/accounts-payable/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.view` |
| create | `POST /api/accounts-payable/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.create` |
| update | `PATCH /api/accounts-payable/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.edit` |
| remove | `DELETE /api/accounts-payable/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.delete` |
| addPayment | `POST /api/accounts-payable/:id/payments` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `accounts_payable.edit` |

## actividad

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/actividad/` | (no existía) | (ruta nueva) | lo de cada uno |

## apostillas

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/apostillas/` | (no existía) | (ruta nueva) | `apostillas.view` |
| cifras | `GET /api/apostillas/cifras` | (no existía) | (ruta nueva) | `apostillas.view` |
| catalogo | `GET /api/apostillas/catalogo` | (no existía) | (ruta nueva) | `apostillas.view` |
| personas | `GET /api/apostillas/personas` | (no existía) | (ruta nueva) | `apostillas.edit` |
| verAjustes | `GET /api/apostillas/ajustes` | (no existía) | (ruta nueva) | `apostillas.view` |
| guardarAjustes | `PUT /api/apostillas/ajustes` | (no existía) | (ruta nueva) | `apostillas.config` |
| deLead | `GET /api/apostillas/de-cliente/:leadId` | (no existía) | (ruta nueva) | `apostillas.view` |
| deVenta | `GET /api/apostillas/de-venta/:conversionId` | (no existía) | (ruta nueva) | `apostillas.view` |
| descargarDocumento | `GET /api/apostillas/documentos/:docId` | (no existía) | (ruta nueva) | `apostillas.view` |
| crear | `POST /api/apostillas/` | (no existía) | (ruta nueva) | `apostillas.asociar` |
| porId | `GET /api/apostillas/:id` | (no existía) | (ruta nueva) | `apostillas.view` |
| editar | `PATCH /api/apostillas/:id` | (no existía) | (ruta nueva) | `apostillas.edit` |
| enlazar | `POST /api/apostillas/:id/enlazar` | (no existía) | (ruta nueva) | `apostillas.asociar` |
| subirDocumento | `POST /api/apostillas/:id/documentos` | (no existía) | (ruta nueva) | `apostillas.edit` |

## asignacion

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| entrada | `POST /api/asignacion/entrada` | (no existía) | (ruta nueva) | — |
| listar | `GET /api/asignacion/` | (no existía) | (ruta nueva) | `webhooks_salientes.view` |
| decisiones | `GET /api/asignacion/decisiones` | (no existía) | (ruta nueva) | `webhooks_salientes.view` |
| reenviar | `POST /api/asignacion/decisiones/:id/reenviar` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| crear | `POST /api/asignacion/` | (no existía) | (ruta nueva) | `webhooks_salientes.create` |
| cambiar | `PATCH /api/asignacion/:id` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| nuevaClave | `POST /api/asignacion/:id/clave` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| prueba | `POST /api/asignacion/:id/prueba` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| ponerPais | `PUT /api/asignacion/:id/paises/:pais` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| quitarPais | `DELETE /api/asignacion/:id/paises/:pais` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| ponerSedes | `PUT /api/asignacion/:id/sedes` | (no existía) | (ruta nueva) | `webhooks_salientes.edit` |
| borrar | `DELETE /api/asignacion/:id` | (no existía) | (ruta nueva) | `webhooks_salientes.delete` |

## auth

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| login | `POST /api/auth/login` | nada (pública) | cualquiera, sin sesión | — |
| refresh | `POST /api/auth/refresh` | nada (pública) | cualquiera, sin sesión | — |
| logout | `POST /api/auth/logout` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| forgotPassword | `POST /api/auth/forgot-password` | (no existía) | (ruta nueva) | — |
| login | `POST /api/auth/login` | nada (pública) | cualquiera, sin sesión | — |
| refresh | `POST /api/auth/refresh` | nada (pública) | cualquiera, sin sesión | — |
| logout | `POST /api/auth/logout` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| setPassword | `POST /api/auth/set-password` | nada (pública) | cualquiera, sin sesión | — |
| me | `GET /api/auth/me` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| changePassword | `POST /api/auth/change-password` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| updateMyProfile | `PATCH /api/auth/me` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| pedirCodigoMiCorreo | `POST /api/auth/me/email/codigo` | (no existía) | (ruta nueva) | `cuenta.cambiar_correo` |
| updateMyEmail | `PATCH /api/auth/me/email` | sesión · a mano: auth.controller.js · updateMyEmail | tutor | `cuenta.cambiar_correo` |

## automatizaciones

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| (anónima) | `GET /api/automatizaciones/` | (no existía) | (ruta nueva) | `automatizaciones.view` |
| (anónima) | `GET /api/automatizaciones/:id/ejecuciones` | (no existía) | (ruta nueva) | `automatizaciones.view` |
| (anónima) | `GET /api/automatizaciones/:id/simular` | (no existía) | (ruta nueva) | `automatizaciones.view` |
| (anónima) | `POST /api/automatizaciones/` | (no existía) | (ruta nueva) | `automatizaciones.edit` |
| (anónima) | `PATCH /api/automatizaciones/:id` | (no existía) | (ruta nueva) | `automatizaciones.edit` |
| (anónima) | `DELETE /api/automatizaciones/:id` | (no existía) | (ruta nueva) | `automatizaciones.edit` |
| (anónima) | `POST /api/automatizaciones/ejecuciones/:ejecucionId/reintentar` | (no existía) | (ruta nueva) | `automatizaciones.edit` |

## avisos-sistema

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| verAvisos | `GET /api/avisos-sistema/` | (no existía) | (ruta nueva) | `avisos_sistema.view` |
| guardarAvisos | `PUT /api/avisos-sistema/` | (no existía) | (ruta nueva) | `avisos_sistema.edit` |

## campanas-control

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| ver | `GET /api/campanas-control/:projectId` | (no existía) | (ruta nueva) | `campanas_control.cambiar` |
| guardarAjustes | `PUT /api/campanas-control/:projectId/ajustes` | (no existía) | (ruta nueva) | `campanas_control.ajustes` |
| cambiar | `POST /api/campanas-control/:projectId/cambios` | (no existía) | (ruta nueva) | `campanas_control.cambiar` |

## certifex

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| recibir | `POST /api/certifex/consultas` | nada (pública) | cualquiera, sin sesión | — |
| recibirSolicitud | `POST /api/certifex/solicitudes` | nada (pública) | cualquiera, sin sesión | — |
| recibirCompletado | `POST /api/certifex/completados` | nada (pública) | cualquiera, sin sesión | — |
| estado | `GET /api/certifex/emisiones/estado` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| centros | `GET /api/certifex/emisiones/centros` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| cursos | `GET /api/certifex/emisiones/cursos` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| logo | `GET /api/certifex/emisiones/logo` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| diploma | `GET /api/certifex/emisiones/diploma/:nexp` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| resumen | `GET /api/certifex/diplomas/resumen` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| solicitudes | `GET /api/certifex/diplomas/solicitudes` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| porAvisar | `GET /api/certifex/diplomas/por-avisar` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| terminados | `GET /api/certifex/diplomas/terminados` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| diplomas | `GET /api/certifex/diplomas` | sesión · rol (admin, superadmin) o permiso diplomas.view | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.view` o `diplomas.emit` |
| envios | `GET /api/certifex/diplomas/envios` | (no existía) | (ruta nueva) | `diplomas.view` o `diplomas.emit` |
| editar | `POST /api/certifex/diplomas/editar` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| pedir | `POST /api/certifex/diplomas/pedir` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| aprobarEmitir | `POST /api/certifex/diplomas/aprobar-emitir` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| emitir | `POST /api/certifex/diplomas/emitir` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| avisos | `POST /api/certifex/diplomas/avisos` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| avisosLote | `POST /api/certifex/diplomas/avisos/lote` | (no existía) | (ruta nueva) | `diplomas.emit` |
| nuevo | `POST /api/certifex/diplomas/nuevo` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| formaciones | `GET /api/certifex/diplomas/formaciones` | sesión · rol (admin, superadmin) o permiso diplomas.emit | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `diplomas.emit` |
| listar | `GET /api/certifex/consultas` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `certifex_consultas.view` |
| actualizar | `PATCH /api/certifex/consultas/:id` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `certifex_consultas.edit` |
| listar | `GET /api/certifex/emisiones` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.view_emisiones` |
| decidir | `POST /api/certifex/emisiones/decisiones` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.aprobar` |
| emitir | `POST /api/certifex/emisiones/emitir` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.aprobar` |
| rechazar | `POST /api/certifex/diplomas/rechazar` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.aprobar` |
| avisosRechazo | `POST /api/certifex/diplomas/avisos-rechazo` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.avisar` |
| revocar | `POST /api/certifex/diplomas/revocar` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.revocar` |
| disponibilidad | `GET /api/certifex/diplomas/revertir` | (no existía) | (ruta nueva) | `diplomas.revertir` |
| revertir | `POST /api/certifex/diplomas/revertir` | (no existía) | (ruta nueva) | `diplomas.revertir` |
| corregir | `POST /api/certifex/diplomas/corregir` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.edit` |
| subirFirma | `POST /api/certifex/diplomas/firma` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.edit` |
| verFirma | `GET /api/certifex/diplomas/firma/:matriculaId` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.view_emisiones` |
| sincronizarFormacion | `POST /api/certifex/diplomas/formaciones/sincronizar` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo · soloRoles(admin, superadmin) | superadmin, admin | `diplomas.edit` |
| diploma · el diploma en formato de imprenta | `GET /api/certifex/emisiones/diploma/:nexp` | cuando el diploma en formato de imprenta: a mano, certifex.emisiones.js · diploma | superadmin, admin | `diplomas.imprenta` |

## change-requests

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/change-requests/` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.view` |
| create | `POST /api/change-requests/` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.create` |
| getById | `GET /api/change-requests/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.view` |
| update | `PATCH /api/change-requests/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.edit` |
| remove | `DELETE /api/change-requests/:id` | sesión · roleGuard(admin, superadmin, project_manager) +superadmin +soporte por el atajo | superadmin, admin, soporte, project_manager | `change_requests.delete` |
| reopen | `POST /api/change-requests/:id/reopen` | sesión · roleGuard(admin, superadmin, project_manager) +superadmin +soporte por el atajo | superadmin, admin, soporte, project_manager | `change_requests.reopen` |
| approve | `POST /api/change-requests/:id/approve` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.approve` |
| getApprovalSignature | `GET /api/change-requests/approvals/:approvalId/signature` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.view` |
| uploadAttachment | `POST /api/change-requests/:id/attachments` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.edit` |
| downloadAttachment | `GET /api/change-requests/attachments/:attachmentId/download` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.view` |
| deleteAttachment | `DELETE /api/change-requests/attachments/:attachmentId` | sesión | superadmin, admin, gestor, soporte, project_manager | `change_requests.edit` |

## client-errors

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| (anónima) | `POST /api/client-errors/` | nada (pública) | cualquiera, sin sesión | — |

## cobros-externos

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/cobros-externos/estado` | (no existía) | (ruta nueva) | `cobros_externos.view` |
| listarPaypal | `GET /api/cobros-externos/paypal` | (no existía) | (ruta nueva) | `cobros_externos.view` |
| sincronizarPaypal | `POST /api/cobros-externos/paypal/sincronizar` | (no existía) | (ruta nueva) | `cobros_externos.edit` |
| enlazarPaypal | `POST /api/cobros-externos/paypal/:id/enlazar` | (no existía) | (ruta nueva) | `cobros_externos.edit` |
| listarExtractos | `GET /api/cobros-externos/banco/extractos` | (no existía) | (ruta nueva) | `cobros_externos.view` |
| subirExtracto | `POST /api/cobros-externos/banco/extractos` | (no existía) | (ruta nueva) | `cobros_externos.edit` |
| listarMovimientos | `GET /api/cobros-externos/banco/movimientos` | (no existía) | (ruta nueva) | `cobros_externos.view` |
| confirmarMovimiento | `POST /api/cobros-externos/banco/movimientos/:id/confirmar` | (no existía) | (ruta nueva) | `cobros_externos.edit` |
| descartarMovimiento | `POST /api/cobros-externos/banco/movimientos/:id/descartar` | (no existía) | (ruta nueva) | `cobros_externos.edit` |
| webhookPaypal | `POST /api/paypal-webhook/:projectId` | (no existía) | (ruta nueva) | — |

## commissions

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listRules | `GET /api/commissions/rules` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `commissions.view` |
| createRule | `POST /api/commissions/rules` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `commissions.reglas` |
| updateRule | `PATCH /api/commissions/rules/:id` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `commissions.reglas` |
| deleteRule | `DELETE /api/commissions/rules/:id` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `commissions.reglas` |
| listMine | `GET /api/commissions/me` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| statsMine | `GET /api/commissions/me/stats` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| listAll | `GET /api/commissions/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `commissions.view` |
| statsAll | `GET /api/commissions/stats` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `commissions.view` |
| pay | `PATCH /api/commissions/:id/pay` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `commissions.pagar` |
| recalculate | `POST /api/commissions/recalculate/:conversionId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `commissions.edit` |

## compras-meta

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| ver | `GET /api/compras-meta/:projectId` | (no existía) | (ruta nueva) | `compras_meta.gestionar` |
| guardar | `PUT /api/compras-meta/:projectId/ajustes` | (no existía) | (ruta nueva) | `compras_meta.gestionar` |
| probar | `POST /api/compras-meta/:projectId/prueba` | (no existía) | (ruta nueva) | `compras_meta.gestionar` |
| reenviar | `POST /api/compras-meta/:projectId/reenviar` | (no existía) | (ruta nueva) | `compras_meta.gestionar` |

## conciliacion

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/conciliacion/facturas-cobros` | (no existía) | (ruta nueva) | `facturas.gestionar` |
| enlazar | `POST /api/conciliacion/facturas-cobros/enlazar` | (no existía) | (ruta nueva) | `facturas.gestionar` |
| enlazarSeguras | `POST /api/conciliacion/facturas-cobros/enlazar-seguras` | (no existía) | (ruta nueva) | `facturas.gestionar` |

## connectors

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/connectors/` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.view` |
| (anónima) | `GET /api/connectors/lectura-mensajes` | (no existía) | (ruta nueva) | `connectors.view` |
| (anónima) | `GET /api/connectors/lectura-mensajes/:empresaId/control` | (no existía) | (ruta nueva) | `mcp.administrar` |
| mcpUrl | `POST /api/connectors/:id/mcp-url` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.edit` |
| getById | `GET /api/connectors/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.view` |
| create | `POST /api/connectors/` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.create` |
| update | `PATCH /api/connectors/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.edit` |
| remove | `DELETE /api/connectors/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.delete` |
| preview | `POST /api/connectors/:id/preview` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.edit` |
| runImport | `POST /api/connectors/:id/import` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `connectors.edit` |
| create · conectores de todo el sistema (alcance «sistema») | `POST /api/connectors/` | cuando conectores de todo el sistema (alcance «sistema»): a mano, connectors.controller.js · esSuperadmin | superadmin | `connectors.sistema` |
| update · conectores de todo el sistema (alcance «sistema») | `PATCH /api/connectors/:id` | cuando conectores de todo el sistema (alcance «sistema»): a mano, connectors.controller.js · esSuperadmin | superadmin | `connectors.sistema` |
| remove · conectores de todo el sistema (alcance «sistema») | `DELETE /api/connectors/:id` | cuando conectores de todo el sistema (alcance «sistema»): a mano, connectors.controller.js · esSuperadmin | superadmin | `connectors.sistema` |

## consultas

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| mias | `GET /api/consultas/mias` | (no existía) | (ruta nueva) | lo de cada uno |
| leerAhora | `POST /api/consultas/leer-ahora` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| adjunto | `GET /api/consultas/adjuntos/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| reintentar | `POST /api/consultas/mensajes/:mensajeId/reintentar` | (no existía) | (ruta nueva) | lo de cada uno |
| tokensDelTutor | `GET /api/consultas/tutores/:tutorId/tokens` | (no existía) | (ruta nueva) | `consultas.gestionar` o `tutores.gestionar` |
| guardarToken | `PUT /api/consultas/tutores/:tutorId/token` | (no existía) | (ruta nueva) | `consultas.gestionar` o `tutores.gestionar` |
| alumnosSinMensajes | `GET /api/consultas/alumnos-sin-mensajes` | (no existía) | (ruta nueva) | `consultas.atender` |
| escribirAlAlumno | `POST /api/consultas/alumnos/:id/escribir` | (no existía) | (ruta nueva) | lo de cada uno |
| miCarga | `GET /api/consultas/carga` | (no existía) | (ruta nueva) | `consultas.atender` |
| guardarMiCarga | `POST /api/consultas/carga` | (no existía) | (ruta nueva) | `consultas.atender` |
| panelDeTutores | `GET /api/consultas/tutores-panel` | (no existía) | (ruta nueva) | `consultas.view` |
| campusSinTutor | `GET /api/consultas/campus-sin-tutor` | (no existía) | (ruta nueva) | `consultas.view` |
| sincronizarAlumnosAhora | `POST /api/consultas/sincronizar-alumnos` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| verMetricas | `GET /api/consultas/metricas` | (no existía) | (ruta nueva) | `consultas.atender` |
| estadoDelPlugin | `GET /api/consultas/campus/:projectId/plugin` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| codigoDeConexion | `POST /api/consultas/campus/:projectId/plugin/codigo` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| desactivarPlugin | `DELETE /api/consultas/campus/:projectId/plugin` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| respuestas | `GET /api/consultas/respuestas` | (no existía) | (ruta nueva) | lo de cada uno |
| crearRespuesta | `POST /api/consultas/respuestas` | (no existía) | (ruta nueva) | lo de cada uno |
| importarRespuestas | `POST /api/consultas/respuestas/importar` | (no existía) | (ruta nueva) | lo de cada uno |
| cambiarRespuesta | `PUT /api/consultas/respuestas/:rid` | (no existía) | (ruta nueva) | lo de cada uno |
| borrarRespuesta | `DELETE /api/consultas/respuestas/:rid` | (no existía) | (ruta nueva) | lo de cada uno |
| panel | `GET /api/consultas/` | (no existía) | (ruta nueva) | `consultas.view` |
| ver | `GET /api/consultas/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| contexto | `GET /api/consultas/:id/contexto` | (no existía) | (ruta nueva) | lo de cada uno |
| responder | `POST /api/consultas/:id/responder` | (no existía) | (ruta nueva) | lo de cada uno |
| cerrar | `POST /api/consultas/:id/cerrar` | (no existía) | (ruta nueva) | lo de cada uno |
| anotar | `POST /api/consultas/:id/notas` | (no existía) | (ruta nueva) | lo de cada uno |
| tutoresPosibles | `GET /api/consultas/:id/tutores` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| reasignar | `POST /api/consultas/:id/reasignar` | (no existía) | (ruta nueva) | `consultas.gestionar` |
| adjuntoPublico | `GET /api/adjunto-consulta/:token` | (no existía) | (ruta nueva) | — |
| alumnosSinMensajes · las de todos los tutores (?todas=1) | `GET /api/consultas/alumnos-sin-mensajes` | (no existía) | (ruta nueva) | `consultas.view` |
| verMetricas · las de todos los tutores (?todas=1) | `GET /api/consultas/metricas` | (no existía) | (ruta nueva) | `consultas.view` |

## conversions

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/conversions/` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| listProductos | `GET /api/conversions/productos` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| cuotas | `GET /api/conversions/cuotas` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| filas | `GET /api/conversions/filas` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| posiblesRepetidas | `GET /api/conversions/posibles-repetidas` | (no existía) | (ruta nueva) | `conversions.edit` |
| productosConCursoMoodle | `GET /api/conversions/productos-con-curso` | (no existía) | (ruta nueva) | `conversions.view` |
| sinFechaInicio | `GET /api/conversions/sin-fecha-inicio` | (no existía) | (ruta nueva) | `conversions.edit` |
| listByLead | `GET /api/conversions/by-lead/:leadId` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| getById | `GET /api/conversions/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| create | `POST /api/conversions/` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.create` |
| update | `PATCH /api/conversions/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.edit` |
| addPayment | `POST /api/conversions/:id/payments` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| removePayment | `DELETE /api/conversions/payments/:paymentId` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| listInstallments | `GET /api/conversions/:id/installments` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| documentoAlCobrarVenta | `GET /api/conversions/:id/documento-al-cobrar` | (no existía) | (ruta nueva) | `conversions.cobros` |
| documentosCuotasVenta | `GET /api/conversions/:id/documentos-cuotas` | (no existía) | (ruta nueva) | `conversions.view` |
| generateInstallments | `POST /api/conversions/:id/installments/generate` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| updateInstallment | `PATCH /api/conversions/installments/:instId` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| payInstallment | `POST /api/conversions/installments/:instId/pay` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| editPaidInstallment | `PATCH /api/conversions/installments/:instId/paid` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| unpayInstallment | `POST /api/conversions/installments/:instId/unpay` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| deleteInstallment | `DELETE /api/conversions/installments/:instId` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.cobros` |
| get | `GET /api/conversions/:id/reparto` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| set | `PUT /api/conversions/:id/reparto` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `conversions.reparto` |
| remove | `DELETE /api/conversions/:id/reparto` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `conversions.reparto` |
| list | `GET /api/conversions/:id/refunds` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.view` |
| create | `POST /api/conversions/:id/refunds` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `conversions.devoluciones` |
| remove | `DELETE /api/conversions/refunds/:refundId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `conversions.devoluciones` |
| listar | `GET /api/conversions/:id/adicionales` | (no existía) | (ruta nueva) | `conversions.view` |
| anadir | `POST /api/conversions/:id/adicionales` | (no existía) | (ruta nueva) | `conversions.edit` |
| quitar | `DELETE /api/conversions/:id/adicionales/:itemId` | (no existía) | (ruta nueva) | `conversions.edit` |
| cobrar | `POST /api/conversions/:id/adicionales/:itemId/cobro` | (no existía) | (ruta nueva) | `conversions.cobros` |
| get | `GET /api/conversions/:id/baja` | (no existía) | (ruta nueva) | `conversions.view` |
| set | `PUT /api/conversions/:id/baja` | (no existía) | (ruta nueva) | `conversions.baja_alumno` |
| remove | `DELETE /api/conversions/:id/baja` | (no existía) | (ruta nueva) | `conversions.baja_alumno` |
| remove | `DELETE /api/conversions/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `conversions.delete` |
| addPayment · que el cobro salga ya facturado (si no, queda en la cola; no da 403) | `POST /api/conversions/:id/payments` | cuando que el cobro salga ya facturado (si no, queda en la cola; no da 403): a mano, conversion.service.js · autoInvoice (puedeEmitirFactura) | superadmin, admin y gestor/soporte/project_manager con «factura_manager» | `facturas.emitir` |

## convocatorias

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| embudo | `GET /api/convocatorias/embudo` | sesión | superadmin, admin, gestor, soporte, project_manager | `convocatorias.view` |
| pendientes | `GET /api/convocatorias/pendientes` | sesión | superadmin, admin, gestor, soporte, project_manager | `convocatorias.view` |
| deLead | `GET /api/convocatorias/lead/:leadId` | sesión | superadmin, admin, gestor, soporte, project_manager | `convocatorias.view` |
| ofrecer | `POST /api/convocatorias/:id/ofrecer` | sesión | superadmin, admin, gestor, soporte, project_manager | `convocatorias.ofrecer` |
| actualizarOfrecimiento | `PATCH /api/convocatorias/ofrecimientos/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `convocatorias.ofrecer` |
| listar | `GET /api/convocatorias/` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `convocatorias.view` |
| listarDelAmbito | `GET /api/convocatorias/ambito` | (no existía) | (ruta nueva) | `convocatorias.view` |
| crear | `POST /api/convocatorias/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `convocatorias.create` |
| editar | `PATCH /api/convocatorias/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `convocatorias.edit` |

## copia-diaria

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| descargar | `GET /api/copia-diaria/descarga/:fichero` | (no existía) | (ruta nueva) | — |

## correos

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/correos/` | (no existía) | (ruta nueva) | `correos.view` |
| recuento | `GET /api/correos/recuento` | (no existía) | (ruta nueva) | `correos.view` |
| sincronizar | `POST /api/correos/sincronizar` | (no existía) | (ruta nueva) | `correos.sincronizar` |
| listar | `GET /api/correos/buzones` | (no existía) | (ruta nueva) | `correos.view` |
| crear | `POST /api/correos/buzones` | (no existía) | (ruta nueva) | `correos.buzones` |
| probar | `POST /api/correos/buzones/probar` | (no existía) | (ruta nueva) | `correos.buzones` |
| cambiar | `PATCH /api/correos/buzones/:id` | (no existía) | (ruta nueva) | `correos.buzones` |
| quitar | `DELETE /api/correos/buzones/:id` | (no existía) | (ruta nueva) | `correos.buzones` |
| probar | `POST /api/correos/buzones/:id/probar` | (no existía) | (ruta nueva) | `correos.buzones` |
| usarComoCorreoDeEmpresa | `POST /api/correos/buzones/:id/correo-de-empresa` | (no existía) | (ruta nueva) | `correos.buzones` |
| uno | `GET /api/correos/:id` | (no existía) | (ruta nueva) | `correos.view` |

## credentials

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/credentials/` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `credentials.view` |
| iaEnUso | `GET /api/credentials/ia` | (no existía) | (ruta nueva) | `credentials.view` |
| upsert | `POST /api/credentials/` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `credentials.edit` |
| test | `POST /api/credentials/:id/test` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `credentials.edit` |
| remove | `DELETE /api/credentials/:id` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `credentials.edit` |

## cursos-pendientes

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| resumen | `GET /api/cursos-pendientes/resumen` | (no existía) | (ruta nueva) | lo de cada uno |
| controlSubidas | `GET /api/cursos-pendientes/subidas` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| listar | `GET /api/cursos-pendientes/` | (no existía) | (ruta nueva) | lo de cada uno |
| crear | `POST /api/cursos-pendientes/` | (no existía) | (ruta nueva) | lo de cada uno |
| detalle | `GET /api/cursos-pendientes/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| modificar | `PATCH /api/cursos-pendientes/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| publicar | `POST /api/cursos-pendientes/:id/publicar` | (no existía) | (ruta nueva) | lo de cada uno |
| sumarAlumna | `POST /api/cursos-pendientes/:id/alumnas` | (no existía) | (ruta nueva) | lo de cada uno |
| marcarAlumna | `PATCH /api/cursos-pendientes/:id/alumnas/:alumnaId` | (no existía) | (ruta nueva) | lo de cada uno |
| abrirSubidas | `POST /api/cursos-pendientes/:id/subidas` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| marcarSubida | `PATCH /api/cursos-pendientes/:id/subidas/:punto` | (no existía) | (ruta nueva) | `tutores.gestionar` |

## diploma-confirmacion

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estados | `GET /api/diploma-confirmacion/` | (no existía) | (ruta nueva) | `diplomas.view` o `diplomas.emit` |
| pedir | `POST /api/diploma-confirmacion/pedir` | (no existía) | (ruta nueva) | `diplomas.emit` |
| reenviar | `POST /api/diploma-confirmacion/:matriculaId/reenviar` | (no existía) | (ruta nueva) | `diplomas.emit` |
| reaplicar | `POST /api/diploma-confirmacion/:matriculaId/aplicar` | (no existía) | (ruta nueva) | `diplomas.emit` |
| formulario | `GET /api/cd/:token` | (no existía) | (ruta nueva) | — |
| responder | `POST /api/cd/:token` | (no existía) | (ruta nueva) | — |

## documents

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/documents/` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `documents.view` |
| download | `GET /api/documents/:id/download` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `documents.view` |
| audit | `GET /api/documents/:id/audit` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, soporte | `documents.auditar` |
| peekNumber | `GET /api/documents/next-number` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.numeracion` |
| setNumber | `POST /api/documents/set-number` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.numeracion` |
| preview | `POST /api/documents/preview` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `documents.create` |
| generate | `POST /api/documents/generate` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.create` |
| regenerate | `POST /api/documents/:id/regenerate` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.create` |
| resendEmail | `POST /api/documents/:id/resend-email` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.create` |
| remove | `DELETE /api/documents/:id` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `documents.delete` |

## dossiers

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| upload | `POST /api/dossiers/upload` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `dossiers.upload` |
| getPresignedUrl | `GET /api/dossiers/:id/url` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `dossiers.view` |
| getHistory | `GET /api/dossiers/product/:productId/history` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `dossiers.view` |

## email-sequences

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/secuencias-email/` | sesión | superadmin, admin, gestor, soporte, project_manager | `email_sequences.view` |
| listRuns | `GET /api/secuencias-email/runs` | sesión | superadmin, admin, gestor, soporte, project_manager | `email_sequences.view` |
| getById | `GET /api/secuencias-email/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `email_sequences.view` |
| create | `POST /api/secuencias-email/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `email_sequences.create` |
| update | `PATCH /api/secuencias-email/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `email_sequences.edit` |
| remove | `DELETE /api/secuencias-email/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `email_sequences.delete` |
| startManual | `POST /api/secuencias-email/runs/start` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `email_sequences.lanzar` |
| stopRun | `POST /api/secuencias-email/runs/:runId/stop` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `email_sequences.lanzar` |

## email-templates

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getVariables | `GET /api/email-templates/variables` | sesión | superadmin, admin, gestor, soporte, project_manager | `email_templates.view` |
| list | `GET /api/email-templates/` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `email_templates.view` |
| getById | `GET /api/email-templates/:id` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `email_templates.view` |
| preview | `POST /api/email-templates/:id/render` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `email_templates.view` |
| create | `POST /api/email-templates/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `email_templates.create` |
| update | `PATCH /api/email-templates/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `email_templates.edit` |
| remove | `DELETE /api/email-templates/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `email_templates.delete` |

## expenses

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listExpenses | `GET /api/expenses/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.view` |
| resumen | `GET /api/expenses/resumen` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.view` |
| uploadComprobante | `POST /api/expenses/upload-comprobante` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.create` |
| downloadComprobante | `GET /api/expenses/comprobante/:key` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.view` |
| getExpense | `GET /api/expenses/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.view` |
| createExpense | `POST /api/expenses/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.create` |
| updateExpense | `PATCH /api/expenses/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.edit` |
| deleteExpense | `DELETE /api/expenses/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `expenses.delete` |

## factura-automatica

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| interruptor | `GET /api/factura-automatica/interruptor` | (no existía) | (ruta nueva) | `facturas.view` |
| estado | `GET /api/factura-automatica/venta/:conversionId` | (no existía) | (ruta nueva) | `facturas.view` |
| reenviar | `POST /api/factura-automatica/venta/:conversionId/reenviar` | (no existía) | (ruta nueva) | `facturas.cola` |
| quitarPausa | `POST /api/factura-automatica/venta/:conversionId/quitar-pausa` | (no existía) | (ruta nueva) | `facturas.devolver_a_cola` |
| verEnvio | `GET /api/factura-automatica/venta/:conversionId/envio` | (no existía) | (ruta nueva) | `facturas.view` |
| guardarEnvio | `PUT /api/factura-automatica/venta/:conversionId/envio` | (no existía) | (ruta nueva) | `facturas.envio_auto` |
| guardarDatosFiscales | `PUT /api/factura-automatica/venta/:conversionId/datos-fiscales` | (no existía) | (ruta nueva) | `conversions.edit` |
| panel | `GET /api/factura-automatica/panel` | (no existía) | (ruta nueva) | `facturas.automatica` |
| formulario | `GET /api/fd/:token` | (no existía) | (ruta nueva) | — |
| responder | `POST /api/fd/:token` | (no existía) | (ruta nueva) | — |

## facturacion-ajustes

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| ver | `GET /api/facturacion-ajustes/` | (no existía) | (ruta nueva) | `facturas.automatica_configurar` |
| guardarGlobal | `PUT /api/facturacion-ajustes/` | (no existía) | (ruta nueva) | `facturas.automatica_configurar` |
| guardarCampus | `PATCH /api/facturacion-ajustes/campus/:projectId` | (no existía) | (ruta nueva) | `facturas.automatica_configurar` |
| verRegistro | `GET /api/facturacion-ajustes/registro` | (no existía) | (ruta nueva) | `facturas.automatica_configurar` |

## facturacion-auditoria

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/facturacion-auditoria/estado` | (no existía) | (ruta nueva) | `facturas.auditoria` |
| historial | `GET /api/facturacion-auditoria/historial` | (no existía) | (ruta nueva) | `facturas.auditoria` |
| simular | `GET /api/facturacion-auditoria/simular` | (no existía) | (ruta nueva) | `facturas.auditoria` |
| auditar | `POST /api/facturacion-auditoria/auditar` | (no existía) | (ruta nueva) | `facturas.auditoria` |
| reanudar | `POST /api/facturacion-auditoria/reanudar` | (no existía) | (ruta nueva) | `facturas.auditoria` |

## facturas-colaborador

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| (anónima) | `GET /api/facturas-colaborador/enlace/:token` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `POST /api/facturas-colaborador/enlace/:token` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `POST /api/facturas-colaborador/enlace/:token/sin-factura` | (no existía) | (ruta nueva) | — |
| (anónima) | `DELETE /api/facturas-colaborador/enlace/:token/sin-factura` | (no existía) | (ruta nueva) | — |
| archivoLocal | `GET /api/facturas-colaborador/archivo-local/:id` | nada (pública) | cualquiera, sin sesión | — |
| justificanteLocal | `GET /api/facturas-colaborador/justificante-local/:id` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `GET /api/facturas-colaborador/pago/:token` | (no existía) | (ruta nueva) | — |
| (anónima) | `POST /api/facturas-colaborador/pago/:token/confirmar` | (no existía) | (ruta nueva) | — |
| (anónima) | `POST /api/facturas-colaborador/pago/:token/opinion` | (no existía) | (ruta nueva) | — |
| (anónima) | `POST /api/facturas-colaborador/pago/:token/no-recibido` | (no existía) | (ruta nueva) | — |
| (anónima) | `GET /api/facturas-colaborador/mias` | sesión · checkPermission(facturas_colaborador.subir) sin roles de más | superadmin, colaborador y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.subir` |
| (anónima) | `POST /api/facturas-colaborador/mias/:id` | sesión · checkPermission(facturas_colaborador.subir) sin roles de más | superadmin, colaborador y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.subir` |
| (anónima) | `GET /api/facturas-colaborador/mias/:id/archivo` | sesión · checkPermission(facturas_colaborador.subir) sin roles de más | superadmin, colaborador y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.subir` |
| (anónima) | `GET /api/facturas-colaborador/empresas` | sesión · permiso facturas_colaborador.ver_todas o facturas_colaborador.gestionar | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` o `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/colaboradores` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `POST /api/facturas-colaborador/colaboradores` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/colaboradores/redactoras-sin-ficha` | (no existía) | (ruta nueva) | `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/colaboradores/:id` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `PATCH /api/facturas-colaborador/colaboradores/:id` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `POST /api/facturas-colaborador/colaboradores/:id/baja` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `POST /api/facturas-colaborador/colaboradores/:id/alta` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/colaboradores/:id/registro` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/envio` | (no existía) | (ruta nueva) | `facturas_colaborador.gestionar` |
| (anónima) | `PUT /api/facturas-colaborador/envio/fecha` | (no existía) | (ruta nueva) | `facturas_colaborador.gestionar` |
| (anónima) | `PUT /api/facturas-colaborador/envio/persona` | (no existía) | (ruta nueva) | `facturas_colaborador.gestionar` |
| (anónima) | `POST /api/facturas-colaborador/envio/ahora` | (no existía) | (ruta nueva) | `facturas_colaborador.gestionar` |
| (anónima) | `GET /api/facturas-colaborador/mes` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/facturas` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/coste-por-campus` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/zip` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/facturas/:id/archivo` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/facturas/:id/registro` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `GET /api/facturas-colaborador/facturas/:id/desglose` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |
| (anónima) | `POST /api/facturas-colaborador/facturas/:id/validar` | (no existía) | (ruta nueva) | `facturas_colaborador.validar` |
| (anónima) | `POST /api/facturas-colaborador/facturas/:id/anular` | sesión · checkPermission(facturas_colaborador.anular) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.anular` |
| (anónima) | `POST /api/facturas-colaborador/facturas/:id/reenviar` | sesión · checkPermission(facturas_colaborador.gestionar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.gestionar` |
| (anónima) | `POST /api/facturas-colaborador/facturas/pagar` | sesión · checkPermission(facturas_colaborador.pagar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.pagar` |
| (anónima) | `POST /api/facturas-colaborador/facturas/:id/deshacer-pago` | sesión · checkPermission(facturas_colaborador.pagar) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.pagar` |
| (anónima) | `GET /api/facturas-colaborador/facturas/:id/justificante` | sesión · checkPermission(facturas_colaborador.ver_todas) sin roles de más | superadmin, admin y quien tenga el permiso por rol a medida o excepción | `facturas_colaborador.ver_todas` |

## feedback

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| panel | `GET /api/feedback/panel` | sesión | superadmin, admin, gestor, soporte, project_manager | `feedback.view` |
| lista | `GET /api/feedback/lista` | sesión | superadmin, admin, gestor, soporte, project_manager | `feedback.view` |
| exportar | `GET /api/feedback/exportar` | (no existía) | (ruta nueva) | `feedback.exportar` |
| deUnLead | `GET /api/feedback/lead/:leadId` | sesión | superadmin, admin, gestor, soporte, project_manager | `feedback.view` |
| enviarLoRevisado | `POST /api/feedback/lead/:leadId/enviar` | sesión | superadmin, admin, gestor, soporte, project_manager | `feedback.enviar` |
| noEnviar | `POST /api/feedback/lead/:leadId/no-enviar` | sesión | superadmin, admin, gestor, soporte, project_manager | `feedback.enviar` |
| servir | `GET /api/f/cabecera/:projectId` | nada (pública) | cualquiera, sin sesión | — |
| servir | `GET /api/f/cabecera/:projectId.png` | nada (pública) | cualquiera, sin sesión | — |
| servirInsignia | `GET /api/f/insignia/:projectId` | nada (pública) | cualquiera, sin sesión | — |
| encuesta | `GET /api/f/:token` | nada (pública) | cualquiera, sin sesión | — |
| responder | `POST /api/f/:token` | nada (pública) | cualquiera, sin sesión | — |

## field-definitions

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listByProject | `GET /api/field-definitions/project/:projectId` | sesión | superadmin, admin, gestor, soporte, project_manager | `field_defs.view` |
| create | `POST /api/field-definitions/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `field_defs.edit` |
| update | `PATCH /api/field-definitions/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `field_defs.edit` |
| remove | `DELETE /api/field-definitions/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `field_defs.edit` |
| reorder | `POST /api/field-definitions/reorder` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `field_defs.edit` |

## forms

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| publicMeta | `GET /api/forms/public/:embedId` | nada (pública) | cualquiera, sin sesión | — |
| publicSubmit | `POST /api/forms/public/:embedId/submit` | nada (pública) | cualquiera, sin sesión | — |
| publicWebhook | `POST /api/forms/webhook/:embedId` | nada (pública) | cualquiera, sin sesión | — |
| publicMailhook | `POST /api/forms/mailhook/:embedId` | nada (pública) | cualquiera, sin sesión | — |
| list | `GET /api/forms/` | sesión | superadmin, admin, gestor, soporte, project_manager | `forms.view` |
| getById | `GET /api/forms/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `forms.view` |
| getStatus | `GET /api/forms/:id/status` | sesión | superadmin, admin, gestor, soporte, project_manager | `forms.view` |
| listEvents | `GET /api/forms/:id/events` | sesión | superadmin, admin, gestor, soporte, project_manager | `forms.view` |
| create | `POST /api/forms/` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `forms.create` |
| update | `PATCH /api/forms/:id` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `forms.edit` |
| remove | `DELETE /api/forms/:id` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `forms.delete` |
| startListening | `POST /api/forms/:id/listen` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `forms.edit` |
| stopListening | `POST /api/forms/:id/listen/stop` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `forms.edit` |

## google-analytics

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/google-analytics/estado` | (no existía) | (ruta nueva) | `google_analytics.view` |
| embudo | `GET /api/google-analytics/embudo` | (no existía) | (ruta nueva) | `google_analytics.view` |
| paginas | `GET /api/google-analytics/paginas` | (no existía) | (ruta nueva) | `google_analytics.view` |
| sincronizar | `POST /api/google-analytics/sincronizar` | (no existía) | (ruta nueva) | `google_analytics.edit` |

## horas

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| (anónima) | `POST /api/horas/contador/entrar` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `POST /api/horas/contador/salir` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `GET /api/horas/contador/estado` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `POST /api/horas/contador/aceptar` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `POST /api/horas/contador/tramo` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `PUT /api/horas/contador/captura/:id` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `GET /api/horas/contador/tareas` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `POST /api/horas/contador/tareas` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `PATCH /api/horas/contador/tareas/:id` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `DELETE /api/horas/contador/tareas/:id` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `GET /api/horas/tramos` | (no existía) | (ruta nueva) | `horas.view` o `horas.fichar` |
| (anónima) | `GET /api/horas/tareas` | (no existía) | (ruta nueva) | `horas.view` o `horas.fichar` |
| (anónima) | `GET /api/horas/tareas/proyectos` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `POST /api/horas/tareas` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `PATCH /api/horas/tareas/:id` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `DELETE /api/horas/tareas/:id` | (no existía) | (ruta nueva) | `horas.fichar` |
| (anónima) | `GET /api/horas/capturas` | (no existía) | (ruta nueva) | `horas.capturas` o `horas.fichar` |
| imagen | `GET /api/horas/capturas/:id/imagen` | (no existía) | (ruta nueva) | `horas.capturas` o `horas.fichar` |
| (anónima) | `GET /api/horas/equipo` | (no existía) | (ruta nueva) | `horas.view` |
| equipoExcel | `GET /api/horas/equipo/excel` | (no existía) | (ruta nueva) | `horas.view` |
| (anónima) | `GET /api/horas/ahora` | (no existía) | (ruta nueva) | `horas.view` |
| (anónima) | `GET /api/horas/borrado/ensayo` | (no existía) | (ruta nueva) | `horas.configurar` |
| (anónima) | `GET /api/horas/ajustes` | (no existía) | (ruta nueva) | `horas.configurar` |
| (anónima) | `PUT /api/horas/ajustes` | (no existía) | (ruta nueva) | `horas.configurar` |
| (anónima) | `GET /api/horas/ajustes/personas` | (no existía) | (ruta nueva) | `horas.configurar` |
| (anónima) | `GET /api/horas/ajustes/personas/:userId` | (no existía) | (ruta nueva) | `horas.configurar` |
| (anónima) | `PUT /api/horas/ajustes/personas/:userId` | (no existía) | (ruta nueva) | `horas.configurar` |

## ia-analisis

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| preguntarCtrl | `POST /api/ia-analisis/preguntar` | (no existía) | (ruta nueva) | `reports_ia.generar` |

## impagos

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| resumen | `GET /api/impagos/resumen` | (no existía) | (ruta nueva) | `impagos.view` |
| verAjustes | `GET /api/impagos/ajustes` | (no existía) | (ruta nueva) | `impagos.view` |
| guardarAjustes | `PUT /api/impagos/ajustes/:projectId` | (no existía) | (ruta nueva) | `impagos.ajustes` |
| verCorreo | `GET /api/impagos/ajustes/:projectId/correo` | (no existía) | (ruta nueva) | `impagos.view` |
| verFicha | `GET /api/impagos/ficha/:leadId` | (no existía) | (ruta nueva) | `leads.view` |
| acordar | `POST /api/impagos/cuotas/:id/acuerdo` | (no existía) | (ruta nueva) | `impagos.acuerdo` |
| quitarAcuerdo | `DELETE /api/impagos/cuotas/:id/acuerdo` | (no existía) | (ruta nueva) | `impagos.acuerdo` |
| revisarOtraVez | `POST /api/impagos/cuotas/:id/revisar` | (no existía) | (ruta nueva) | `impagos.gestionar` |
| suspenderAhora | `POST /api/impagos/cuotas/:id/suspender` | (no existía) | (ruta nueva) | `impagos.gestionar` |

## incidencias

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/incidencias/` | (no existía) | (ruta nueva) | `incidencias.view` |
| metricas | `GET /api/incidencias/metricas` | (no existía) | (ruta nueva) | `incidencias.view` |
| descargarAdjunto | `GET /api/incidencias/adjuntos/:adjuntoId` | (no existía) | (ruta nueva) | `incidencias.view` |
| personas | `GET /api/incidencias/personas` | (no existía) | (ruta nueva) | `incidencias.create` o `incidencias.edit` |
| crear | `POST /api/incidencias/` | (no existía) | (ruta nueva) | `incidencias.create` |
| porId | `GET /api/incidencias/:id` | (no existía) | (ruta nueva) | `incidencias.view` |
| editar | `PATCH /api/incidencias/:id` | (no existía) | (ruta nueva) | `incidencias.edit` |
| subirAdjunto | `POST /api/incidencias/:id/adjuntos` | (no existía) | (ruta nueva) | `incidencias.create` o `incidencias.edit` |

## informe-mensual

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| descargarConEnlace | `GET /api/informe-mensual/descarga/:issuerId/:periodo` | (no existía) | (ruta nueva) | — |
| informe | `GET /api/informe-mensual/` | (no existía) | (ruta nueva) | `reports.informe_mensual` |
| excel | `GET /api/informe-mensual/excel` | (no existía) | (ruta nueva) | `reports.informe_mensual` |
| zip | `GET /api/informe-mensual/zip` | (no existía) | (ruta nueva) | `reports.informe_mensual` |

## installation

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getInstallation | `GET /api/installation/` | sesión | superadmin, admin, gestor, soporte, project_manager | `installation.view` |
| updateInstallation | `PATCH /api/installation/` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `installation.edit` |

## integrations

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/integrations/` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `integrations.view` |
| panel | `GET /api/integrations/conexiones` | (no existía) | (ruta nueva) | `integrations.view` |
| salud | `GET /api/integrations/salud` | (no existía) | (ruta nueva) | `integrations.salud` |
| comprobar | `POST /api/integrations/salud/comprobar` | (no existía) | (ruta nueva) | `integrations.salud` |
| ver | `GET /api/integrations/moodle/ritmo` | (no existía) | (ruta nueva) | `integrations.view` |
| guardar | `PUT /api/integrations/moodle/ritmo` | (no existía) | (ruta nueva) | `integrations.moodle_ritmo` |
| ver | `GET /api/integrations/moodle/categorias` | (no existía) | (ruta nueva) | `integrations.view` |
| guardar | `PUT /api/integrations/moodle/categorias` | (no existía) | (ruta nueva) | `integrations.edit` |
| ver | `GET /api/integrations/moodle/roles-tutora` | (no existía) | (ruta nueva) | `integrations.view` |
| guardar | `PUT /api/integrations/moodle/roles-tutora` | (no existía) | (ruta nueva) | `integrations.edit` |
| sitios | `POST /api/integrations/google/gsc/sitios` | (no existía) | (ruta nueva) | `integrations.google` |
| ver | `GET /api/integrations/google/:servicio` | (no existía) | (ruta nueva) | `integrations.view` |
| guardar | `PUT /api/integrations/google/:servicio` | (no existía) | (ruta nueva) | `integrations.google` |
| probar | `POST /api/integrations/google/:servicio/probar` | (no existía) | (ruta nueva) | `integrations.google` |
| quitar | `DELETE /api/integrations/google/:servicio` | (no existía) | (ruta nueva) | `integrations.google` |
| getOne | `GET /api/integrations/:provider` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `integrations.view` |
| upsert | `PUT /api/integrations/` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `integrations.edit` |
| test | `POST /api/integrations/:provider/test` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `integrations.edit` |
| remove | `DELETE /api/integrations/:provider` | sesión · roleGuard(superadmin, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `integrations.edit` |

## invoices

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getIssuerLogo | `GET /api/invoices/issuers/:id/logo` | nada (pública) | cualquiera, sin sesión | — |
| facturacionAlDia | `GET /api/invoices/facturacion-al-dia` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| setFacturacionAlDia | `PUT /api/invoices/facturacion-al-dia` | sesión · a mano: invoices.controller.js · esFacturaManager | superadmin y admin/gestor/soporte/project_manager con «factura_manager» | `facturas.cola` |
| generarDeCola | `POST /api/invoices/cola/generar` | sesión · a mano: invoices.controller.js · esFacturaManager | superadmin y admin/gestor/soporte/project_manager con «factura_manager» | `facturas.cola` |
| cobrosDeVentaEnCola | `GET /api/invoices/cola/venta/:conversionId` | (no existía) | (ruta nueva) | `facturas.view` |
| emitirColaHasta | `POST /api/invoices/cola/emitir-hasta` | sesión · a mano: invoices.controller.js · esFacturaManager | superadmin y admin/gestor/soporte/project_manager con «factura_manager» | `facturas.cola` |
| list | `GET /api/invoices/` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| stats | `GET /api/invoices/stats` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| siguienteNumero | `GET /api/invoices/siguiente-numero` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| ventasSinFactura | `GET /api/invoices/ventas-sin-factura` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| pendientesDeAnular | `GET /api/invoices/pendientes-de-anular` | (no existía) | (ruta nueva) | `facturas.view` |
| listRegimenes | `GET /api/invoices/regimenes` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| resolveRegimen | `GET /api/invoices/resolve-regimen` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| createRegimen | `POST /api/invoices/regimenes` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| updateRegimen | `PATCH /api/invoices/regimenes/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| deleteRegimen | `DELETE /api/invoices/regimenes/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| listTemplates | `GET /api/invoices/templates` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| createTemplate | `POST /api/invoices/templates` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| getTemplate | `GET /api/invoices/templates/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| updateTemplate | `PATCH /api/invoices/templates/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| deleteTemplate | `DELETE /api/invoices/templates/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| listIssuers | `GET /api/invoices/issuers` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| createIssuer | `POST /api/invoices/issuers` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| updateIssuer | `PATCH /api/invoices/issuers/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| deleteIssuer | `DELETE /api/invoices/issuers/:id` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| uploadIssuerLogo | `POST /api/invoices/issuers/:id/logo` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| deleteIssuerLogo | `DELETE /api/invoices/issuers/:id/logo` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| getConfig | `GET /api/invoices/config` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| updateConfig | `PATCH /api/invoices/config` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| listSequences | `GET /api/invoices/sequences` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| setSequence | `POST /api/invoices/sequences` | sesión · a mano: invoices.controller.js · isAdmin(req) | superadmin, admin, soporte | `facturas.configurar` |
| leadFiscalData | `GET /api/invoices/lead-fiscal/:leadId` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| byConversion | `GET /api/invoices/by-conversion/:conversionId` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| getOne | `GET /api/invoices/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| create | `POST /api/invoices/` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.create` |
| update | `PATCH /api/invoices/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `facturas.edit` |
| corregir | `PATCH /api/invoices/:id/corregir` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo · a mano: invoices.model.js · puedeGestionarFactura | superadmin, admin y gestor con «factura_manager» | `facturas.gestionar` |
| updateFechas | `PATCH /api/invoices/:id/fechas` | sesión · a mano: invoices.model.js · puedeEditarFechas | superadmin, admin y gestor/soporte/project_manager con «editar_fechas_factura» | `facturas.editar_fechas` |
| marcarEntregada | `PATCH /api/invoices/:id/entregada` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.completar` |
| asociarVenta | `PATCH /api/invoices/:id/asociar` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo · a mano: invoices.model.js · puedeGestionarFactura | superadmin, admin y gestor con «factura_manager» | `facturas.gestionar` |
| pdf | `GET /api/invoices/:id/pdf` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.view` |
| send | `POST /api/invoices/:id/send` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.enviar` |
| enviadaPorWhatsapp | `POST /api/invoices/:id/enviada-whatsapp` | (no existía) | (ruta nueva) | `facturas.envio_auto` |
| markPaid | `POST /api/invoices/:id/mark-paid` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.cobrar` |
| cobrarProforma | `POST /api/invoices/:id/cobrar-proforma` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo · a mano: invoices.controller.js · esFacturaManager | superadmin y admin/gestor/soporte con «factura_manager» | `facturas.cola` |
| cancel | `POST /api/invoices/:id/cancel` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.anular` |
| anular | `POST /api/invoices/:id/anular` | (no existía) | (ruta nueva) | `facturas.gestionar` |
| destroy | `DELETE /api/invoices/:id` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo · a mano: invoices.model.js · puedeGestionarFactura | superadmin, admin y gestor con «factura_manager» | `facturas.gestionar` |
| eliminarPorError | `POST /api/invoices/:id/eliminar-por-error` | (no existía) | (ruta nueva) | `facturas.eliminar_por_error` |
| devolverACola | `POST /api/invoices/:id/devolver-a-cola` | (no existía) | (ruta nueva) | `facturas.devolver_a_cola` |
| marcarAnuladaPorAbono | `POST /api/invoices/:id/marcar-anulada-por-abono` | (no existía) | (ruta nueva) | `facturas.gestionar` |
| rectificar | `POST /api/invoices/:id/rectificar` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo · a mano: invoices.model.js · puedeGestionarFactura | superadmin, admin y gestor con «factura_manager» | `facturas.gestionar` |
| emitir | `POST /api/invoices/:id/emitir` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.emitir_borrador` |
| completarDatos | `POST /api/invoices/:id/completar-datos` | sesión | superadmin, admin, gestor, soporte, project_manager | `facturas.completar` |
| create · la factura es rectificativa (de abono) | `POST /api/invoices/` | cuando la factura es rectificativa (de abono): a mano, invoices.controller.js · create | superadmin, admin y gestor con «factura_manager» | `facturas.gestionar` |
| create · una proforma sin esperar visto bueno (si no, queda pendiente de aprobar; no da 403) | `POST /api/invoices/` | cuando una proforma sin esperar visto bueno (si no, queda pendiente de aprobar; no da 403): a mano, invoices.controller.js · create | superadmin, admin y gestor/soporte/project_manager con «factura_manager» | `facturas.emitir` |

## leads

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| webhook | `POST /api/leads/webhooks/:slug` | nada (pública) | cualquiera, sin sesión | — |
| list | `GET /api/leads/` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| exportWasapi | `GET /api/leads/export/wasapi` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.exportar_wasapi` |
| stats | `GET /api/leads/stats` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| quickCounts | `GET /api/leads/quick-counts` | (no existía) | (ruta nueva) | `leads.view` |
| today | `GET /api/leads/today` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| dashboardSummary | `GET /api/leads/dashboard-summary` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| lookupByEmail | `GET /api/leads/lookup-by-email` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| checkDuplicate | `POST /api/leads/check-duplicate` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| listPending | `GET /api/leads/spam-reports` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.spam` |
| countPending | `GET /api/leads/spam-reports/count` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.spam` |
| resolveReport | `PATCH /api/leads/spam-reports/:reportId` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `leads.spam_resolver` |
| listReviewQueue | `GET /api/leads/review-queue` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.duplicados` |
| listDuplicateGroups | `GET /api/leads/duplicados` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.duplicados` |
| decideReviewQueue | `POST /api/leads/review-queue/:id/decide` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.duplicados` |
| listLeadProducts | `GET /api/leads/:id/products` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| addLeadProduct | `POST /api/leads/:id/products` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| updateLeadProduct | `PATCH /api/leads/:id/products/:lpId` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| removeLeadProduct | `DELETE /api/leads/:id/products/:lpId` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| getById | `GET /api/leads/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| avanceEnMoodle | `GET /api/leads/:id/campus` | (no existía) | (ruta nueva) | `leads.view` |
| diplomaDelAlumno | `GET /api/leads/:id/diploma` | (no existía) | (ruta nueva) | `leads.view` |
| suspensionesEnMoodle | `GET /api/leads/:id/suspensiones-moodle` | (no existía) | (ruta nueva) | `leads.view` |
| mergeLeads | `POST /api/leads/:id/merge` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| createManual | `POST /api/leads/` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.create` |
| bulkCreate | `POST /api/leads/bulk` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.create` |
| update | `PATCH /api/leads/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| changeStatus | `PATCH /api/leads/:id/status` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| addInteraction | `POST /api/leads/:id/interactions` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| updateInteraction | `PATCH /api/leads/:id/interactions/:interactionId` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| deleteInteraction | `DELETE /api/leads/:id/interactions/:interactionId` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| addReminder | `POST /api/leads/:id/reminders` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| completeReminder | `PATCH /api/leads/reminders/:reminderId/complete` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.edit` |
| getLeadSequences | `GET /api/leads/:id/sequences` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| getPurchaseHistory | `GET /api/leads/:id/purchase-history` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| sendLeadEmail | `POST /api/leads/:id/send-email` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.enviar_correo` |
| listLeadEmails | `GET /api/leads/:id/emails` | sesión | superadmin, admin, gestor, soporte, project_manager | `leads.view` |
| reportSpam | `POST /api/leads/:id/report-spam` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.reportar_spam` |
| reassign | `PATCH /api/leads/:id/reassign` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.assign` |
| softDelete | `DELETE /api/leads/:id` | sesión · rol (admin, superadmin) +soporte o permiso leads.delete | superadmin, admin, soporte y quien tenga el permiso por rol a medida o excepción | `leads.delete` |
| restore | `PATCH /api/leads/:id/restore` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `leads.restaurar` |
| reassignPending | `POST /api/leads/reassign-pending` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `leads.assign` |
| softDelete · borrar por cualquier motivo, aunque no sea suyo o tenga ventas | `DELETE /api/leads/:id` | cuando borrar por cualquier motivo, aunque no sea suyo o tenga ventas: a mano, lead.controller.js · softDelete | superadmin, admin, soporte | `leads.delete_cualquiera` |

## links-pago

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| verConfig | `GET /api/links-pago/config` | (no existía) | (ruta nueva) | `links_pago.configurar` o `links_pago.crear` |
| guardarConfig | `PUT /api/links-pago/config` | (no existía) | (ruta nueva) | `links_pago.configurar` |
| verWebhook | `GET /api/links-pago/webhook` | (no existía) | (ruta nueva) | `links_pago.configurar` |
| cambiarWebhook | `PUT /api/links-pago/webhook` | (no existía) | (ruta nueva) | `links_pago.configurar` |
| listarCodigos | `GET /api/links-pago/codigos` | (no existía) | (ruta nueva) | `links_pago.configurar` o `links_pago.crear` |
| crearCodigo | `POST /api/links-pago/codigos` | (no existía) | (ruta nueva) | `links_pago.configurar` |
| desactivarCodigo | `POST /api/links-pago/codigos/:id/desactivar` | (no existía) | (ruta nueva) | `links_pago.configurar` |
| cuotasDisponibles | `GET /api/links-pago/cuotas-disponibles` | (no existía) | (ruta nueva) | `links_pago.crear` |
| buscarCobro | `GET /api/links-pago/buscar-cobro` | (no existía) | (ruta nueva) | `links_pago.crear` |
| conectarStripe | `GET /api/links-pago/conectar-stripe` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| ventasDelProspecto | `GET /api/links-pago/ventas-del-prospecto` | (no existía) | (ruta nueva) | `links_pago.crear` |
| verPlan | `GET /api/links-pago/plan` | (no existía) | (ruta nueva) | `links_pago.crear` |
| generarPlan | `POST /api/links-pago/plan` | (no existía) | (ruta nueva) | `links_pago.crear` |
| verCobroAutomatico | `GET /api/links-pago/cobro-automatico` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| cambiarCobroAutomatico | `PUT /api/links-pago/cobro-automatico` | (no existía) | (ruta nueva) | `links_pago.cobro_automatico` |
| listar | `GET /api/links-pago/externos` | (no existía) | (ruta nueva) | `links_pago.ver_todos` |
| sincronizar | `POST /api/links-pago/externos/sincronizar` | (no existía) | (ruta nueva) | `links_pago.ver_todos` |
| porVincular | `GET /api/links-pago/por-vincular` | (no existía) | (ruta nueva) | `links_pago.ver_todos` |
| buscarVentas | `GET /api/links-pago/por-vincular/ventas` | (no existía) | (ruta nueva) | `links_pago.ver_todos` |
| vincular | `POST /api/links-pago/por-vincular/:id/vincular` | (no existía) | (ruta nueva) | `links_pago.ver_todos` |
| embudo | `GET /api/links-pago/embudo` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| listar | `GET /api/links-pago/` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| detalle | `GET /api/links-pago/:id` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| crear | `POST /api/links-pago/` | (no existía) | (ruta nueva) | `links_pago.crear` |
| anular | `POST /api/links-pago/:id/anular` | (no existía) | (ruta nueva) | `links_pago.crear` o `links_pago.ver_todos` |
| renovar | `POST /api/links-pago/:id/renovar` | (no existía) | (ruta nueva) | `links_pago.crear` |

## make

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/make-webhooks/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.view` |
| getById | `GET /api/make-webhooks/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.view` |
| create | `POST /api/make-webhooks/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.create` |
| update | `PATCH /api/make-webhooks/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.edit` |
| remove | `DELETE /api/make-webhooks/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.delete` |
| rotateSecret | `POST /api/make-webhooks/:id/rotate-secret` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.edit` |
| deliveries | `GET /api/make-webhooks/:id/deliveries` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `make.view` |
| receive | `POST /api/webhooks/make/:slug` | nada (pública) | cualquiera, sin sesión | — |

## matriculas

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getDoc | `GET /api/matriculas/:id/doc/:tipo` | nada (pública) | cualquiera, sin sesión | — |
| list | `GET /api/matriculas/` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `matriculas.view` |
| getById | `GET /api/matriculas/:id` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `matriculas.view` |
| create | `POST /api/matriculas/` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `matriculas.create` |
| update | `PATCH /api/matriculas/:id` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `matriculas.edit` |
| remove | `DELETE /api/matriculas/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `matriculas.delete` |
| setEstado | `POST /api/matriculas/:id/estado` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `matriculas.cambiar_estado` |
| uploadDoc | `POST /api/matriculas/:id/doc/:tipo` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `matriculas.edit` |

## mcp

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/mcp/panel/` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| crearToken | `POST /api/mcp/panel/tokens` | sesión · a mano: mcp.acceso.js · puedeUsarMcp | superadmin, admin y gestor/soporte/project_manager con «usa_mcp» | `mcp.usar` |
| revocarToken | `DELETE /api/mcp/panel/tokens/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| crearCodigo | `POST /api/mcp/panel/tokens/:id/codigo` | (no existía) | (ruta nueva) | `mcp.usar` |
| desbloquearUrl | `POST /api/mcp/panel/tokens/:id/desbloquear` | sesión · a mano: mcp.acceso.js · puedeUsarMcp | superadmin, admin y gestor/soporte/project_manager con «usa_mcp» | `mcp.usar` |
| decidirConexion | `PATCH /api/mcp/panel/conexiones/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| personas | `GET /api/mcp/panel/personas` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `mcp.administrar` |
| cambiarAcceso | `PATCH /api/mcp/panel/personas/:id` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `mcp.administrar` |
| actividad | `GET /api/mcp/panel/actividad` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `mcp.administrar` |
| interruptor | `POST /api/mcp/panel/interruptor` | sesión · soloRoles(superadmin) | superadmin | `mcp.supervisar` |
| (anónima) | `GET /api/mcp/oauth/recurso/mcp/u/:secreto` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `GET /api/mcp/oauth/metadatos` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `GET /api/mcp/oauth/.well-known/oauth-authorization-server` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `GET /api/mcp/oauth/.well-known/openid-configuration` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `POST /api/mcp/oauth/register` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `GET /api/mcp/oauth/authorize` | nada (pública) | cualquiera, sin sesión | — |
| (anónima) | `POST /api/mcp/oauth/token` | nada (pública) | cualquiera, sin sesión | — |
| atenderPeticion | `POST /api/mcp/` | a mano: mcp.acceso.js · puedeUsarMcp | cualquiera, sin sesión | `mcp.usar` |
| metodoNoPermitido | `GET /api/mcp/` | nada (pública) | cualquiera, sin sesión | — |
| metodoNoPermitido | `DELETE /api/mcp/` | nada (pública) | cualquiera, sin sesión | — |
| atenderPeticion | `POST /api/mcp/u/:secreto` | a mano: mcp.acceso.js · puedeUsarMcp | cualquiera, sin sesión | `mcp.usar` |
| metodoNoPermitido | `GET /api/mcp/u/:secreto` | nada (pública) | cualquiera, sin sesión | — |
| metodoNoPermitido | `DELETE /api/mcp/u/:secreto` | nada (pública) | cualquiera, sin sesión | — |
| decidirConexion · rechazar un Claude conectado a la URL de otra persona | `PATCH /api/mcp/panel/conexiones/:id` | cuando rechazar un Claude conectado a la URL de otra persona: a mano, mcp.conexiones.js · decidir | superadmin | `mcp.supervisar` |
| atenderPeticion · las herramientas del seguimiento de WhatsApp con IA (CRM#1572) | `POST /api/mcp/` | (no existía) | (ruta nueva) | `whatsapp.evaluar_ia` |
| atenderPeticion · las herramientas del seguimiento de WhatsApp con IA (CRM#1572) | `POST /api/mcp/u/:secreto` | (no existía) | (ruta nueva) | `whatsapp.evaluar_ia` |
| atenderPeticion · las herramientas que cambian prospectos desde Claude (CRM#1622) | `POST /api/mcp/` | (no existía) | (ruta nueva) | `mcp.escribir_prospectos` |
| atenderPeticion · las herramientas que cambian prospectos desde Claude (CRM#1622) | `POST /api/mcp/u/:secreto` | (no existía) | (ruta nueva) | `mcp.escribir_prospectos` |
| atenderPeticion · asociar cobros de Stripe desde Claude (tarea 2059) | `POST /api/mcp/` | (no existía) | (ruta nueva) | `mcp.asociar_cobros` |
| atenderPeticion · asociar cobros de Stripe desde Claude (tarea 2059) | `POST /api/mcp/u/:secreto` | (no existía) | (ruta nueva) | `mcp.asociar_cobros` |

## messages

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listConversations | `GET /api/mensajes/conversations` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| unreadCount | `GET /api/mensajes/conversations/unread-count` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| createConversation | `POST /api/mensajes/conversations` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| listMessages | `GET /api/mensajes/conversations/:id/messages` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| sendMessage | `POST /api/mensajes/conversations/:id/messages` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| markRead | `PATCH /api/mensajes/conversations/:id/read` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| typing | `POST /api/mensajes/conversations/:id/typing` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| getTyping | `GET /api/mensajes/conversations/:id/typing` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| deleteMessage | `DELETE /api/mensajes/messages/:msgId` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| availableUsers | `GET /api/mensajes/users/available` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |
| onlineUsers | `GET /api/mensajes/users/online` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `mensajes.usar` |

## meta-ads

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listAccounts | `GET /api/meta-ads/accounts` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| getAccount | `GET /api/meta-ads/account` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| connect | `POST /api/meta-ads/connect` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| updateToken | `PATCH /api/meta-ads/accounts/:accountId/token` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| disconnect | `DELETE /api/meta-ads/accounts/:accountId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| syncNow | `POST /api/meta-ads/accounts/:accountId/sync` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| backfill | `POST /api/meta-ads/accounts/:accountId/backfill` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| listCampaigns | `GET /api/meta-ads/campaigns` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| campaignDetail | `GET /api/meta-ads/campaigns/:campaignId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| listAdSets | `GET /api/meta-ads/campaigns/:campaignId/adsets` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| listAds | `GET /api/meta-ads/adsets/:adsetId/ads` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| dashboard | `GET /api/meta-ads/dashboard` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| listAssociations | `GET /api/meta-ads/associations` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| setAssociations | `POST /api/meta-ads/associations` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| listAdSetAssociations | `GET /api/meta-ads/adset-associations` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| setAdSetAssociations | `POST /api/meta-ads/adset-associations` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.edit` |
| getRoi | `GET /api/meta-ads/roi` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |
| getProductsView | `GET /api/meta-ads/products-view` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `meta_ads.view` |

## monitask

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/monitask/estado` | (no existía) | (ruta nueva) | `monitask.view` o `monitask.configurar` |
| crearConexion | `POST /api/monitask/conexiones` | (no existía) | (ruta nueva) | `monitask.configurar` |
| renombrarConexion | `PATCH /api/monitask/conexiones/:id` | (no existía) | (ruta nueva) | `monitask.configurar` |
| guardarApp | `PUT /api/monitask/conexion` | (no existía) | (ruta nueva) | `monitask.configurar` |
| desconectar | `DELETE /api/monitask/conexion` | (no existía) | (ruta nueva) | `monitask.configurar` |
| autorizar | `POST /api/monitask/conexion/autorizar` | (no existía) | (ruta nueva) | `monitask.configurar` |
| sincronizar | `POST /api/monitask/sincronizar` | (no existía) | (ruta nueva) | `monitask.configurar` |
| personas | `GET /api/monitask/personas` | (no existía) | (ruta nueva) | `monitask.configurar` |
| emparejar | `PATCH /api/monitask/personas/:id` | (no existía) | (ruta nueva) | `monitask.configurar` |
| actividad | `GET /api/monitask/actividad` | (no existía) | (ruta nueva) | `monitask.view` |
| dias | `GET /api/monitask/actividad/:id/dias` | (no existía) | (ruta nueva) | `monitask.view` |
| detalleDelDia | `GET /api/monitask/actividad/:id/dias/:dia` | (no existía) | (ruta nueva) | `monitask.view` |
| captura | `GET /api/monitask/actividad/:id/dias/:dia/capturas/:ms` | (no existía) | (ruta nueva) | `monitask.capturas` |
| cotejo | `GET /api/monitask/cotejo` | (no existía) | (ruta nueva) | `monitask.view` |
| vueltaOAuth | `GET /api/monitask/oauth/callback` | (no existía) | (ruta nueva) | — |

## moodle

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| campus | `GET /api/moodle/campus` | (no existía) | (ruta nueva) | `moodle.view` |
| cursos | `GET /api/moodle/cursos` | (no existía) | (ruta nueva) | `moodle.view` |
| revision | `GET /api/moodle/campus/:id/revision` | (no existía) | (ruta nueva) | `moodle.view` |
| categorias | `GET /api/moodle/categorias` | (no existía) | (ruta nueva) | `moodle.view` |
| alumnos | `GET /api/moodle/cursos/:id/alumnos` | (no existía) | (ruta nueva) | `moodle.view` |
| estructura | `GET /api/moodle/cursos/:id/estructura` | (no existía) | (ruta nueva) | `moodle.view` |
| recursos | `GET /api/moodle/cursos/:id/recursos` | (no existía) | (ruta nueva) | `moodle.view` |
| productos | `GET /api/moodle/campus/:id/productos-cursos` | (no existía) | (ruta nueva) | `moodle.cursos_producto` |
| cursosMoodle | `GET /api/moodle/campus/:id/cursos-moodle` | (no existía) | (ruta nueva) | `moodle.cursos_producto` |
| unir | `PUT /api/moodle/campus/:id/productos/:productId/curso` | (no existía) | (ruta nueva) | `moodle.cursos_producto` |
| quitar | `DELETE /api/moodle/campus/:id/productos/:productId/curso` | (no existía) | (ruta nueva) | `moodle.cursos_producto` |
| campus | `GET /api/moodle/contenido/campus` | (no existía) | (ruta nueva) | `moodle.subir_contenido` |
| cursos | `GET /api/moodle/contenido/cursos` | (no existía) | (ruta nueva) | `moodle.subir_contenido` |
| curso | `GET /api/moodle/contenido/cursos/:id` | (no existía) | (ruta nueva) | `moodle.subir_contenido` |
| subir | `POST /api/moodle/contenido/cursos/:id/secciones/:seccion` | (no existía) | (ruta nueva) | `moodle.subir_contenido` |
| verAjustes | `GET /api/moodle/suspension/ajustes` | (no existía) | (ruta nueva) | `moodle.suspender_ajustes` |
| guardarAjuste | `PUT /api/moodle/suspension/ajustes/:projectId` | (no existía) | (ruta nueva) | `moodle.suspender_ajustes` |
| ver | `GET /api/moodle/suspension/alumnos/:leadId` | (no existía) | (ruta nueva) | `moodle.suspender` |
| suspender | `POST /api/moodle/suspension/alumnos/:leadId` | (no existía) | (ruta nueva) | `moodle.suspender` |
| reactivar | `POST /api/moodle/suspension/alumnos/:leadId/reactivar` | (no existía) | (ruta nueva) | `moodle.suspender` |
| conectar | `POST /api/moodle/campus/:id/conexion` | (no existía) | (ruta nueva) | `moodle.conectar` |
| desconectar | `DELETE /api/moodle/campus/:id/conexion` | (no existía) | (ruta nueva) | `moodle.conectar` |

## notifications

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/notifications/` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| unreadCount | `GET /api/notifications/unread-count` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| getPreferences | `GET /api/notifications/preferences` | (no existía) | (ruta nueva) | lo de cada uno |
| putPreferences | `PUT /api/notifications/preferences` | (no existía) | (ruta nueva) | lo de cada uno |
| markReadGroup | `PATCH /api/notifications/read-group` | (no existía) | (ruta nueva) | lo de cada uno |
| markRead | `PATCH /api/notifications/:id/read` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| markAllRead | `PATCH /api/notifications/mark-all-read` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |

## novedades

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/novedades/` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `novedades.view` |
| pdf | `GET /api/novedades/:version/pdf` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | `novedades.view` |
| envios | `GET /api/novedades/:version/envios` | sesión · roleGuard(superadmin, soporte, admin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `novedades.envios` |
| enviar | `POST /api/novedades/:version/enviar` | sesión · roleGuard(superadmin, soporte) +superadmin +soporte por el atajo | superadmin, soporte | `novedades.enviar` |
| programada | `GET /api/novedades/:version/programada` | (no existía) | (ruta nueva) | `novedades.enviar` |
| programar | `PUT /api/novedades/:version/programada` | (no existía) | (ruta nueva) | `novedades.enviar` |

## payroll

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listPlans | `GET /api/payroll/plans` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.view` |
| upsertPlan | `PUT /api/payroll/plans` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.edit` |
| deletePlan | `DELETE /api/payroll/plans/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.delete` |
| listHours | `GET /api/payroll/hours` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.view` |
| createHours | `POST /api/payroll/hours` | sesión · roleGuard(admin, superadmin, gestor) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `payroll.create` |
| deleteHours | `DELETE /api/payroll/hours/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.delete` |
| listPeriods | `GET /api/payroll/periods` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.view` |
| getPeriod | `GET /api/payroll/periods/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.view` |
| generatePeriod | `POST /api/payroll/periods/generate` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.edit` |
| closePeriod | `POST /api/payroll/periods/:id/close` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.edit` |
| payPeriod | `POST /api/payroll/periods/:id/pay` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.edit` |
| addAdjustment | `POST /api/payroll/adjustments` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.edit` |
| deleteAdjustment | `DELETE /api/payroll/adjustments/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `payroll.delete` |

## permissions

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getCatalogo | `GET /api/permissions/catalogo` | (no existía) | (ruta nueva) | lo de cada uno |
| getSystemDefaults | `GET /api/permissions/system-defaults` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | lo de cada uno |
| roles | `GET /api/permissions/roles` | (no existía) | (ruta nueva) | `roles.view` |
| guardarRolFijo | `PUT /api/permissions/roles/fijos/:rol` | (no existía) | (ruta nueva) | `roles.edit` |
| crearRolAMedida | `POST /api/permissions/roles/a-medida` | (no existía) | (ruta nueva) | `roles.edit` |
| guardarRolAMedida | `PATCH /api/permissions/roles/a-medida/:id` | (no existía) | (ruta nueva) | `roles.edit` |
| registro | `GET /api/permissions/registro` | (no existía) | (ruta nueva) | `roles.edit` |
| ficha | `GET /api/permissions/personas/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| vistaPreviaDeAlta | `POST /api/permissions/vista-previa-alta` | (no existía) | (ruta nueva) | `users.create` |
| guardarExcepciones | `PUT /api/permissions/personas/:id/excepciones` | (no existía) | (ruta nueva) | `users.excepciones` |
| cambiarRolAMedida | `PUT /api/permissions/personas/:id/rol-a-medida` | (no existía) | (ruta nueva) | `users.excepciones` |
| listCustomRoles | `GET /api/permissions/custom-roles` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `roles.view` |
| getCustomRole | `GET /api/permissions/custom-roles/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `roles.view` |
| createCustomRole | `POST /api/permissions/custom-roles` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `roles.edit` |
| updateCustomRole | `PUT /api/permissions/custom-roles/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `roles.edit` |
| deleteCustomRole | `DELETE /api/permissions/custom-roles/:id` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `roles.edit` |
| getUserPermissions | `GET /api/permissions/users/:userId/permissions` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.excepciones` |
| saveUserPermissions | `PUT /api/permissions/users/:userId/permissions` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.excepciones` |
| getRolePermissions | `GET /api/permissions/role-permissions/:roleKey` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `roles.view` |
| saveRolePermissions | `PUT /api/permissions/role-permissions/:roleKey` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `roles.edit` |
| getClaveDeRol | `GET /api/permissions/claves/:clave/rol/:roleKey` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `roles.view` |
| setClaveDeRol | `PUT /api/permissions/claves/:clave/rol/:roleKey` | sesión · soloRoles(superadmin) | superadmin | `roles.edit` |
| personasDeLaClave | `GET /api/permissions/claves/:clave/personas` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `users.excepciones` |
| setClaveDePersona | `PUT /api/permissions/claves/:clave/personas/:userId` | sesión · soloRoles(superadmin, admin) | superadmin, admin | `users.excepciones` |
| getRoleView | `GET /api/permissions/role-views/:roleKey` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| setRoleView | `PUT /api/permissions/role-views/:roleKey` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `roles.edit` |

## proceso

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listarPasos | `GET /api/proceso/pasos` | sesión · ambitoDelProceso (campus) | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| crearPaso | `POST /api/proceso/pasos` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · ambitoDelProceso (campus) | superadmin, admin, soporte | `proceso.configurar_pasos` |
| reordenarPasos | `PATCH /api/proceso/pasos/orden` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · ambitoDelProceso (campus) | superadmin, admin, soporte | `proceso.configurar_pasos` |
| editarPaso | `PATCH /api/proceso/pasos/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · ambitoDelProceso (campus) | superadmin, admin, soporte | `proceso.configurar_pasos` |
| desactivarPaso | `DELETE /api/proceso/pasos/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · ambitoDelProceso (campus) | superadmin, admin, soporte | `proceso.configurar_pasos` |
| cola | `GET /api/proceso/cola` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| resumenCola | `GET /api/proceso/cola/resumen` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| prioridadesIA | `GET /api/proceso/cola/prioridades` | (no existía) | (ruta nueva) | `proceso.view` |
| seguimiento | `GET /api/proceso/seguimiento` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| resumenSeguimiento | `GET /api/proceso/seguimiento/resumen` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| wasapiSeguimiento | `GET /api/proceso/seguimiento/wasapi` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| pasosDeUnLead | `GET /api/proceso/lead/:leadId` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.view` |
| replanificar | `POST /api/proceso/lead/:leadId/replanificar` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `proceso.replanificar` |
| ajustarPasoDeLead | `PATCH /api/proceso/paso-lead/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.trabajar` |
| anadirSeguimientoDeLead | `POST /api/proceso/lead/:leadId/seguimiento` | sesión | superadmin, admin, gestor, soporte, project_manager | `proceso.trabajar` |

## product-categories

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getTree | `GET /api/product-categories/tree` | sesión | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| arbolesDelAmbito | `GET /api/product-categories/ambito` | (no existía) | (ruta nueva) | `products.view` |
| listByProject | `GET /api/product-categories/project/:projectId` | sesión | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| getAncestors | `GET /api/product-categories/:id/ancestors` | sesión | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| create | `POST /api/product-categories/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `products.categorias` |
| update | `PATCH /api/product-categories/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `products.categorias` |
| remove | `DELETE /api/product-categories/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `products.categorias` |

## products

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/products/` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| list | `GET /api/products/ambito` | (no existía) | (ruta nueva) | `products.view` |
| exportAll | `GET /api/products/export` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.export` |
| leadsStats | `GET /api/products/leads-stats` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| getById | `GET /api/products/:id` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| getImageUrl | `GET /api/products/:id/image-url` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| create | `POST /api/products/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.create` |
| update | `PATCH /api/products/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| deactivate | `DELETE /api/products/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.delete` |
| uploadImage | `POST /api/products/:id/image` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| removeImage | `DELETE /api/products/:id/image` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| listModules | `GET /api/products/:id/modules` | sesión · projectAccess (campus) | superadmin, admin, gestor, soporte, project_manager | `products.view` |
| createModule | `POST /api/products/:id/modules` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| updateModule | `PATCH /api/products/:id/modules/:moduleId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| deleteModule | `DELETE /api/products/:id/modules/:moduleId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| reorderModules | `POST /api/products/:id/modules/reorder` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · projectAccess (campus) | superadmin, admin, soporte | `products.edit` |
| verFormacion | `GET /api/products/:id/formacion` | (no existía) | (ruta nueva) | `products.view` |
| crearFormacion | `POST /api/products/formacion` | (no existía) | (ruta nueva) | `products.create` |
| guardarFormacion | `PUT /api/products/:id/formacion` | (no existía) | (ruta nueva) | `products.edit` |
| verMoodle | `GET /api/products/:id/formacion/moodle` | (no existía) | (ruta nueva) | `moodle.crear_cursos` |
| llevarAMoodle | `POST /api/products/:id/formacion/moodle` | (no existía) | (ruta nueva) | `moodle.crear_cursos` |
| comprobarDesbloqueoMoodle | `POST /api/products/:id/formacion/moodle/desbloqueo` | (no existía) | (ruta nueva) | `moodle.crear_cursos` |
| traerDesbloqueoMoodle | `POST /api/products/:id/formacion/moodle/desbloqueo/traer` | (no existía) | (ruta nueva) | `products.edit` |
| diferenciasDesbloqueoDelCampus | `GET /api/products/formaciones/desbloqueo` | (no existía) | (ruta nueva) | `moodle.crear_cursos` |
| verFueraDeOrden | `GET /api/products/formaciones/orden-modulos` | (no existía) | (ruta nueva) | `products.ordenar_modulos` |
| ordenarModulos | `POST /api/products/formaciones/orden-modulos` | (no existía) | (ruta nueva) | `products.ordenar_modulos` |
| resumenDelCampus | `GET /api/products/formaciones/alumnos` | (no existía) | (ruta nueva) | `products.alumnos` |
| alumnosDeFormacion | `GET /api/products/:id/formacion/alumnos` | (no existía) | (ruta nueva) | `products.alumnos` |
| guardarReglaDeAcceso | `PUT /api/products/formaciones/acceso` | (no existía) | (ruta nueva) | `products.edit` |

## project-channels

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/project-channels/` | sesión | superadmin, admin, gestor, soporte, project_manager | `channels.view` |
| create | `POST /api/project-channels/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `channels.edit` |
| update | `PATCH /api/project-channels/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `channels.edit` |
| remove | `DELETE /api/project-channels/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `channels.edit` |

## projects

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getCatalog | `GET /api/projects/shortcuts/catalog` | sesión | superadmin, admin, gestor, soporte, project_manager | `projects.view` |
| listSociedades | `GET /api/projects/sociedades` | sesión | superadmin, admin, gestor, soporte, project_manager | `projects.view` |
| createSociedad | `POST /api/projects/sociedades` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `projects.create` |
| list | `GET /api/projects/` | sesión | superadmin, admin, gestor, soporte, project_manager | `projects.view` |
| getById | `GET /api/projects/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `projects.view` |
| create | `POST /api/projects/` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `projects.create` |
| update | `PATCH /api/projects/:id` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `projects.edit` |
| regenerateKey | `POST /api/projects/:id/regenerate-webhook-key` | sesión · roleGuard(superadmin) +superadmin +soporte por el atajo | superadmin, soporte | `projects.edit` |
| getUltimoLead | `GET /api/projects/:id/ultimo-lead` | (no existía) | (ruta nueva) | `projects.view` |
| getQueueState | `GET /api/projects/:id/queue-state` | sesión | superadmin, admin, gestor, soporte, project_manager | `projects.view` |

## registro

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/registro/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `registro.view` |
| fuentes | `GET /api/registro/fuentes` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `registro.view` |
| csv | `GET /api/registro/csv` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `registro.view` |
| listar · lo que no es de ningún campus: errores y tareas programadas | `GET /api/registro/` | (no existía) | (ruta nueva) | `registro.sistema` |
| fuentes · lo que no es de ningún campus: errores y tareas programadas | `GET /api/registro/fuentes` | (no existía) | (ruta nueva) | `registro.sistema` |
| csv · lo que no es de ningún campus: errores y tareas programadas | `GET /api/registro/csv` | (no existía) | (ruta nueva) | `registro.sistema` |

## reports

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| overview | `GET /api/informes/overview` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `reports.view` |
| (anónima) | `GET /api/informes/resumen-mensual` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/prospectos` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/ventas` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/general` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/general-facturacion` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/cobros-mensuales` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| (anónima) | `GET /api/informes/ventas-vendedora` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| ventasAsesora | `GET /api/informes/ventas-asesora` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| asesorasMes | `GET /api/informes/asesoras-mes` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| miPuesto | `GET /api/informes/mi-puesto` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| panel | `GET /api/informes/panel` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| seguimiento | `GET /api/informes/seguimiento` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| paises | `GET /api/informes/paises` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| paisesEntrada | `GET /api/informes/paises-entrada` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| formaciones | `GET /api/informes/formaciones` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| canales | `GET /api/informes/canales` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| dondePonerElDinero | `GET /api/informes/canales/dinero` | (no existía) | (ruta nueva) | `reports.dinero` |
| detalle | `GET /api/informes/detalle` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| avisoSinFactura | `GET /api/informes/aviso-sin-factura` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| tasaCierre | `GET /api/informes/tasa-cierre` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| tasaCierreDetalle | `GET /api/informes/tasa-cierre/detalle` | sesión | superadmin, admin, gestor, soporte, project_manager | `reports.mis_informes` |
| baremo | `GET /api/informes/tasa-cierre/baremo` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| guardarBaremo | `PUT /api/informes/tasa-cierre/baremo` | (no existía) | (ruta nueva) | `reports.editar_baremo` |
| quitarBaremo | `DELETE /api/informes/tasa-cierre/baremo` | (no existía) | (ruta nueva) | `reports.editar_baremo` |
| actividadComercial | `GET /api/informes/actividad-comercial` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| actividadComercialDetalle | `GET /api/informes/actividad-comercial/detalle` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| miPuesto · ver el puesto de otra gestora (gestoraId) | `GET /api/informes/mi-puesto` | cuando ver el puesto de otra gestora (gestoraId): a mano, report.controller.js · miPuesto | superadmin, admin, soporte | `reports.puesto_ajeno` |

## revision-formularios

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| (anónima) | `GET /api/revision-formularios/` | (no existía) | (ruta nueva) | `forms.edit` |
| (anónima) | `POST /api/revision-formularios/revisar` | (no existía) | (ruta nueva) | `forms.edit` |
| (anónima) | `POST /api/revision-formularios/exclusiones` | (no existía) | (ruta nueva) | `forms.edit` |
| (anónima) | `DELETE /api/revision-formularios/exclusiones/:id` | (no existía) | (ruta nueva) | `forms.edit` |
| (anónima) | `PUT /api/revision-formularios/cruce` | (no existía) | (ruta nueva) | `forms.edit` |

## sales

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| create | `POST /api/ventas/` | sesión · roleGuard(gestor, admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, gestor, soporte | `ventas.registrar` |
| resumenVentas | `GET /api/ventas/resumen` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `ventas.view` |
| ventasPorAsesora | `GET /api/ventas/por-asesora` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `ventas.view_equipo` |
| sinFormacion | `GET /api/ventas/sin-formacion` | (no existía) | (ruta nueva) | `ventas.view_equipo` |
| ventasPorCliente | `GET /api/ventas/por-cliente` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| topProducts | `GET /api/ventas/top-products` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| facturado | `GET /api/ventas/facturado` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| gestoresStats | `GET /api/ventas/gestores-stats` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `ventas.view_equipo` |
| desglose | `GET /api/ventas/desglose` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| paises | `GET /api/ventas/paises` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| serieVentas | `GET /api/ventas/serie` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| myStats | `GET /api/ventas/my-stats` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.view` |
| setGoal | `POST /api/ventas/goals` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.metas` |
| deleteGoal | `DELETE /api/ventas/goals/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `ventas.metas` |
| create · registrar una venta que no es de nadie («sin gestora») | `POST /api/ventas/` | cuando registrar una venta que no es de nadie («sin gestora»): a mano, sales.controller.js · resolvePermission(conversions.sin_gestora) | superadmin, admin | `conversions.sin_gestora` |

## search-console

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| estado | `GET /api/search-console/estado` | (no existía) | (ruta nueva) | `search_console.view` |
| resumen | `GET /api/search-console/resumen` | (no existía) | (ruta nueva) | `search_console.view` |
| consultas | `GET /api/search-console/consultas` | (no existía) | (ruta nueva) | `search_console.view` |
| paginas | `GET /api/search-console/paginas` | (no existía) | (ruta nueva) | `search_console.view` |
| indexacion | `GET /api/search-console/indexacion` | (no existía) | (ruta nueva) | `search_console.view` |
| semana | `GET /api/search-console/semana` | (no existía) | (ruta nueva) | `search_console.view` |
| sincronizar | `POST /api/search-console/sincronizar` | (no existía) | (ruta nueva) | `search_console.edit` |

## soporte

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/soporte/` | (no existía) | (ruta nueva) | lo de cada uno |
| crear | `POST /api/soporte/` | (no existía) | (ruta nueva) | lo de cada uno |
| tiempos | `GET /api/soporte/tiempos` | (no existía) | (ruta nueva) | lo de cada uno |
| pedirAcceso | `POST /api/soporte/accesos` | (no existía) | (ruta nueva) | `accesos.pedir` |
| listarAccesos | `GET /api/soporte/accesos` | (no existía) | (ruta nueva) | `accesos.view` |
| gestionarAcceso | `PATCH /api/soporte/accesos/:id` | (no existía) | (ruta nueva) | `accesos.gestionar` |
| descargarAdjunto | `GET /api/soporte/adjuntos/:adjuntoId` | (no existía) | (ruta nueva) | lo de cada uno |
| porId | `GET /api/soporte/:id` | (no existía) | (ruta nueva) | lo de cada uno |
| responder | `POST /api/soporte/:id/mensajes` | (no existía) | (ruta nueva) | lo de cada uno |
| cambiarEstado | `PATCH /api/soporte/:id/estado` | (no existía) | (ruta nueva) | `soporte.gestionar` |
| subirAdjunto | `POST /api/soporte/:id/adjuntos` | (no existía) | (ruta nueva) | lo de cada uno |
| borrar | `DELETE /api/soporte/:id` | (no existía) | (ruta nueva) | lo de cada uno |

## status

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getStatus | `GET /api/status/` | nada (pública) | cualquiera, sin sesión | — |
| getIncidents | `GET /api/status/incidents` | nada (pública) | cualquiera, sin sesión | — |
| createIncident | `POST /api/status/incidents` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.edit` |
| updateIncident | `PUT /api/status/incidents/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.edit` |
| updateComponent | `PUT /api/status/components/:slug` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.edit` |
| getErrors | `GET /api/status/errors` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.view` |
| getPiezas | `GET /api/status/piezas` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.view` |
| getCorreos | `GET /api/status/correos` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `status.view` |

## stripe-payments

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| list | `GET /api/stripe-payments/` | sesión | superadmin, admin, gestor, soporte, project_manager | `stripe.view` |
| stats | `GET /api/stripe-payments/stats` | sesión | superadmin, admin, gestor, soporte, project_manager | `stripe.view` |
| sync | `POST /api/stripe-payments/sync` | sesión | superadmin, admin, gestor, soporte, project_manager | `stripe.view` |
| listar | `GET /api/stripe-payments/disputas` | (no existía) | (ruta nueva) | `stripe.edit` |
| sincronizar | `POST /api/stripe-payments/disputas/sincronizar` | (no existía) | (ruta nueva) | `stripe.edit` |
| verAjustes | `GET /api/stripe-payments/disputas/ajustes` | (no existía) | (ruta nueva) | `stripe.edit` |
| guardarAjustes | `PUT /api/stripe-payments/disputas/ajustes` | (no existía) | (ruta nueva) | `stripe.avisos_disputas` |
| detalle | `GET /api/stripe-payments/disputas/:id` | (no existía) | (ruta nueva) | `stripe.edit` |
| gestionar | `PATCH /api/stripe-payments/disputas/:id` | (no existía) | (ruta nueva) | `stripe.edit` |
| anotar | `POST /api/stripe-payments/disputas/:id/notas` | (no existía) | (ruta nueva) | `stripe.edit` |
| listar | `GET /api/stripe-payments/conciliacion` | (no existía) | (ruta nueva) | `stripe.edit` |
| opciones | `GET /api/stripe-payments/conciliacion/opciones` | (no existía) | (ruta nueva) | `stripe.edit` |
| enlazarSeguros | `POST /api/stripe-payments/conciliacion/enlazar-seguros` | (no existía) | (ruta nueva) | `stripe.edit` |
| verAjustes | `GET /api/stripe-payments/cobros-ajustes` | (no existía) | (ruta nueva) | `stripe.view` |
| guardarAjustes | `PUT /api/stripe-payments/cobros-ajustes` | (no existía) | (ruta nueva) | `stripe.edit` |
| verPagadores | `GET /api/stripe-payments/ficha/:id/pagadores` | (no existía) | (ruta nueva) | `leads.view` |
| anadirPagador | `POST /api/stripe-payments/ficha/:id/pagadores` | (no existía) | (ruta nueva) | `leads.edit` |
| quitarPagador | `DELETE /api/stripe-payments/ficha/:id/pagadores/:pagadorId` | (no existía) | (ruta nueva) | `leads.edit` |
| apuntarSugerido | `POST /api/stripe-payments/:id/apuntar-sugerido` | (no existía) | (ruta nueva) | `stripe.apuntar_sugerido` |
| noEsSuyo | `POST /api/stripe-payments/:id/no-es-suyo` | (no existía) | (ruta nueva) | `stripe.apuntar_sugerido` |
| deLaVenta | `GET /api/stripe-payments/de-la-venta/:conversionId` | (no existía) | (ruta nueva) | `stripe.edit` |
| getOne | `GET /api/stripe-payments/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `stripe.view` |
| link | `POST /api/stripe-payments/:id/link` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `stripe.edit` |
| unlink | `DELETE /api/stripe-payments/:id/link` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `stripe.edit` |
| crearVenta | `POST /api/stripe-payments/:id/crear-venta` | (no existía) | (ruta nueva) | `stripe.edit` |
| updateDispute | `PATCH /api/stripe-payments/:id/dispute` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `stripe.edit` |
| webhook | `POST /api/stripe-webhook/:projectId` | nada (pública) | cualquiera, sin sesión | — |

## tareas-programadas

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/tareas-programadas/` | (no existía) | (ruta nueva) | `tareas_programadas.view` |
| cambiarModulo | `PATCH /api/tareas-programadas/modulos/:clave(CORREOS_A_TUTORES)` | (no existía) | (ruta nueva) | `correos_tutores.edit` |
| cambiarModulo | `PATCH /api/tareas-programadas/modulos/:clave` | (no existía) | (ruta nueva) | `tareas_programadas.edit` |
| cambiar | `PATCH /api/tareas-programadas/:nombre` | (no existía) | (ruta nueva) | `tareas_programadas.edit` |

## tasks

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| githubEstado | `GET /api/tasks/github` | (no existía) | (ruta nueva) | `tasks.github` |
| githubConfig | `PATCH /api/tasks/github` | (no existía) | (ruta nueva) | `tasks.github` |
| githubSecretos | `PUT /api/tasks/github/secretos` | (no existía) | (ruta nueva) | `tasks.github` |
| githubPonerUsuario | `PUT /api/tasks/github/usuarios/:login` | (no existía) | (ruta nueva) | `tasks.github` |
| githubQuitarUsuario | `DELETE /api/tasks/github/usuarios/:login` | (no existía) | (ruta nueva) | `tasks.github` |
| (anónima) | `GET /api/tasks/metrics` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/metrics/areas` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/assignees` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/tags` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/historial` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/teams` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/teams/mine` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/teams/empresas` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/teams` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/teams/:teamId` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/teams/:teamId` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/teams/:teamId/roles` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/teams/:teamId/roles/:roleId` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/teams/:teamId/candidates` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PUT /api/tasks/teams/:teamId/members/:userId` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/teams/:teamId/members/:userId` | (no existía) | (ruta nueva) | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/columns` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/columns` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/columns/reorder` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/columns/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/columns/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/areas` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/areas` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/areas/assignments` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/areas/user/:userId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PUT /api/tasks/areas/user/:userId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/areas/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PUT /api/tasks/areas/:id/members` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/external-projects` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/external-projects` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/external-projects/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `GET /api/tasks/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/:id/move` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/:id/return` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/:id/approve` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/:id` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/:id/checklist` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `PATCH /api/tasks/:id/checklist/:itemId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/:id/checklist/:itemId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/:id/comments` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/:id/comments/:commentId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/:id/tags` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/:id/tags/:tagId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `POST /api/tasks/:id/links` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |
| (anónima) | `DELETE /api/tasks/:id/links/:linkId` | sesión · soloRoles(superadmin, admin, colaborador) | superadmin, admin, colaborador | `tasks.view_own` o `tasks.view_all` |

## tutores

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| colaboraciones | `GET /api/tutores/colaboraciones` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| crearColaboracion | `POST /api/tutores/colaboraciones` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| editarColaboracion | `PATCH /api/tutores/colaboraciones/:id` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| borrarColaboracion | `DELETE /api/tutores/colaboraciones/:id` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| ajustes | `GET /api/tutores/ajustes` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| guardarAjustes | `PATCH /api/tutores/ajustes` | sesión · a mano: tutor.controller.js | superadmin, admin | `tutores.ajustes` |
| remitentesDelAviso | `GET /api/tutores/ajustes/remitentes` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| guardarRemitenteDelAviso | `PUT /api/tutores/ajustes/remitentes/:issuerId` | (no existía) | (ruta nueva) | `tutores.ajustes` |
| probarRemitenteDelAviso | `POST /api/tutores/ajustes/remitentes/:issuerId/probar` | (no existía) | (ruta nueva) | `tutores.ajustes` |
| simulacion | `GET /api/tutores/simulacion` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| calcular | `POST /api/tutores/comisiones/calcular` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| resumenComisiones | `GET /api/tutores/comisiones/resumen` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| listarComisiones | `GET /api/tutores/comisiones` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| liquidar | `POST /api/tutores/comisiones/liquidar` | sesión · a mano: tutor.controller.js | superadmin, admin | `tutores.liquidar` |
| cambiarEstadoComision | `PATCH /api/tutores/comisiones/:id/estado` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| revertirComision | `POST /api/tutores/comisiones/:id/revertir` | sesión · a mano: tutor.controller.js | superadmin, admin | `tutores.liquidar` |
| previoDelAviso | `GET /api/tutores/comisiones/aviso` | (no existía) | (ruta nueva) | `tutores.avisar` |
| avisarTutor | `POST /api/tutores/comisiones/avisar` | (no existía) | (ruta nueva) | `tutores.avisar` |
| formacionesSinTutor | `GET /api/tutores/formaciones-sin-tutor` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| pagosSinFormacion | `GET /api/tutores/pagos-sin-formacion` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| marcarBusqueda | `PUT /api/tutores/formaciones/:productId/busqueda` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| anunciosDeTutores | `GET /api/tutores/anuncios` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| cursoDetalle | `GET /api/tutores/curso/:productId` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| miCampus | `GET /api/tutores/mi-campus` | (no existía) | (ruta nueva) | `tutores.mis_cursos` o `tutores.campus_administracion` |
| campusAdministracion | `GET /api/tutores/mi-campus/administracion` | (no existía) | (ruta nueva) | `tutores.campus_administracion` |
| cursoAdministracion | `GET /api/tutores/mi-campus/administracion/cursos/:projectId/:cursoId` | (no existía) | (ruta nueva) | `tutores.campus_administracion` |
| archivoEntregado | `GET /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId/archivo` | (no existía) | (ruta nueva) | `tutores.mis_cursos` o `tutores.campus_administracion` |
| verTarea | `GET /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId` | (no existía) | (ruta nueva) | `tutores.mis_cursos` o `tutores.campus_administracion` |
| verCurso | `GET /api/tutores/mi-campus/cursos/:projectId/:cursoId` | (no existía) | (ruta nueva) | `tutores.mis_cursos` o `tutores.campus_administracion` |
| miRedaccionMoodle | `GET /api/tutores/mi-campus/redaccion-moodle` | (no existía) | (ruta nueva) | `tutores.mis_cursos` |
| calificar | `POST /api/tutores/mi-campus/tareas/:projectId/:cursoId/:tareaId/calificar` | (no existía) | (ruta nueva) | `tutores.mis_cursos` o `tutores.campus_administracion` |
| brochureDelCurso | `GET /api/tutores/curso/:productId/brochure` | sesión · a mano: tutor.controller.js · esTutor \|\| exigirGestion | superadmin, admin, tutor y gestor/soporte/project_manager con «gestor_colaboraciones» | `tutores.mis_cursos` o `tutores.gestionar` |
| supervisionLista | `GET /api/tutores/supervision` | (no existía) | (ruta nueva) | `tutores.supervisar` |
| supervisionResumenSemanal | `GET /api/tutores/supervision/resumen-semanal` | (no existía) | (ruta nueva) | `tutores.supervisar` |
| supervisionMiCampus | `GET /api/tutores/supervision/:id/mi-campus` | (no existía) | (ruta nueva) | `tutores.supervisar` |
| supervisionTareas | `GET /api/tutores/supervision/:id/tareas` | (no existía) | (ruta nueva) | `tutores.supervisar` |
| supervisionRedaccion | `GET /api/tutores/supervision/:id/redaccion-moodle` | (no existía) | (ruta nueva) | `tutores.supervisar` |
| buscar | `GET /api/tutores/buscar` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| listar | `GET /api/tutores/` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| alta | `POST /api/tutores/` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| ficha | `GET /api/tutores/:id` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | lo de cada uno |
| guardarPerfil | `PATCH /api/tutores/:id/perfil` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | lo de cada uno |
| cambiarCobraDesde | `PATCH /api/tutores/:id/cobra-desde` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| cambiarContrasena | `POST /api/tutores/:id/contrasena` | sesión · a mano: tutor.controller.js | superadmin, admin | `tutores.contrasena` |
| reactivarTutor | `POST /api/tutores/:id/reactivar` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| retirarTutor | `DELETE /api/tutores/:id` | sesión · a mano: tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| campusDelTutor | `GET /api/tutores/:id/campus` | (no existía) | (ruta nueva) | lo de cada uno |
| asignarCampus | `POST /api/tutores/:id/campus` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| comprobarCampus | `POST /api/tutores/:id/campus/comprobar` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| desvincularCuenta | `POST /api/tutores/:id/campus/:projectId/desvincular` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| buscarCuentaMoodle | `GET /api/tutores/:id/campus/:projectId/buscar-cuenta` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| vincularCuentaMoodle | `POST /api/tutores/:id/campus/:projectId/vincular` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| campusConCursos | `GET /api/tutores/:id/cursos-moodle` | (no existía) | (ruta nueva) | `tutores.cursos_moodle` |
| cursosDelCampus | `GET /api/tutores/:id/campus/:projectId/cursos-moodle` | (no existía) | (ruta nueva) | `tutores.cursos_moodle` |
| redaccionMoodle | `GET /api/tutores/:id/redaccion-moodle` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| asignarEmpresa | `POST /api/tutores/:id/empresas` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| quitarEmpresa | `DELETE /api/tutores/:id/empresas/:issuerId` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| cambiarDisponible | `PATCH /api/tutores/:id/disponible` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| ficha · la ficha de otro tutor (la suya, el tutor siempre) | `GET /api/tutores/:id` | cuando la ficha de otro tutor (la suya, el tutor siempre): a mano, tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| guardarPerfil · la ficha de otro tutor (la suya, el tutor siempre) | `PATCH /api/tutores/:id/perfil` | cuando la ficha de otro tutor (la suya, el tutor siempre): a mano, tutor.controller.js · exigirGestion | superadmin, admin y gestor/soporte/project_manager/tutor con «gestor_colaboraciones» | `tutores.gestionar` |
| campusDelTutor · la ficha de otro tutor (la suya, el tutor siempre) | `GET /api/tutores/:id/campus` | (no existía) | (ruta nueva) | `tutores.gestionar` |
| guardarPerfil · cambiar el correo del tutor | `PATCH /api/tutores/:id/perfil` | cuando cambiar el correo del tutor: a mano, tutor.controller.js · guardarPerfil | superadmin | `tutores.cambiar_correo` |

## users

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getAvatar | `GET /api/users/:id/avatar` | nada (pública) | cualquiera, sin sesión | — |
| uploadAvatar | `POST /api/users/:id/avatar` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| deleteAvatar | `DELETE /api/users/:id/avatar` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| getViews | `GET /api/users/:id/views` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| setViews | `PATCH /api/users/:id/views` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| misAvisos | `GET /api/users/mis-avisos` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| cambiarMiAviso | `PATCH /api/users/mis-avisos` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor, colaborador | lo de cada uno |
| list | `GET /api/users/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.view` o `equipos.su_equipo` |
| buscar | `GET /api/users/buscar` | (no existía) | (ruta nueva) | `users.view` |
| rolesAsignables | `GET /api/users/roles-asignables` | (no existía) | (ruta nueva) | `users.create` |
| activityLog | `GET /api/users/activity-log` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.view` |
| brevoBloqueos | `GET /api/users/brevo-bloqueos` | (no existía) | (ruta nueva) | `users.view` |
| listAvailability | `GET /api/users/availability` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.view` |
| deleteBlock | `DELETE /api/users/availability-blocks/:blockId` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.edit` |
| listYaNoTrabajan | `GET /api/users/ya-no-trabajan` | (no existía) | (ruta nueva) | lo de cada uno |
| getById | `GET /api/users/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.view` |
| create | `POST /api/users/` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.create` |
| update | `PATCH /api/users/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.edit` |
| deactivate | `DELETE /api/users/:id` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.delete` |
| reactivate | `PATCH /api/users/:id/reactivate` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.edit` |
| setPassword | `PATCH /api/users/:id/password` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · a mano: user.controller.js · setPassword | superadmin, admin | `users.contrasena` |
| avisoCorreo | `GET /api/users/:id/aviso-correo` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo · soloRoles(superadmin) | superadmin | `users.aviso_correo` |
| cambiosDeCorreo | `GET /api/users/:id/cambios-de-correo` | (no existía) | (ruta nueva) | `users.cambios_correo` |
| anularCambioDeCorreo | `POST /api/users/:id/cambios-de-correo/anular` | (no existía) | (ruta nueva) | `users.cambios_correo` |
| desbloquearBrevo | `DELETE /api/users/:id/brevo-bloqueo` | (no existía) | (ruta nueva) | `users.brevo_desbloquear` |
| setAvailability | `PATCH /api/users/:id/availability` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.edit` |
| setYaNoTrabaja | `PATCH /api/users/:id/ya-no-trabaja` | (no existía) | (ruta nueva) | `users.edit` |
| listBlocks | `GET /api/users/:id/availability-blocks` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.view` |
| getEquipoComercial | `GET /api/users/:id/equipo-comercial` | (no existía) | (ruta nueva) | `users.view` |
| setEquipoComercial | `PUT /api/users/:id/equipo-comercial` | (no existía) | (ruta nueva) | `equipos.gestionar` |
| ver | `GET /api/users/:id/moodle-campus` | (no existía) | (ruta nueva) | `users.edit` |
| buscarCuenta | `GET /api/users/:id/moodle-campus/:projectId/buscar-cuenta` | (no existía) | (ruta nueva) | `users.edit` |
| vincular | `POST /api/users/:id/moodle-campus/:projectId/vincular` | (no existía) | (ruta nueva) | `users.edit` |
| desvincular | `POST /api/users/:id/moodle-campus/:projectId/desvincular` | (no existía) | (ruta nueva) | `users.edit` |
| createBlock | `POST /api/users/:id/availability-blocks` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `users.edit` |
| create · dar empresas enteras a un admin, o cambiar el correo de alguien | `POST /api/users/` | cuando dar empresas enteras a un admin, o cambiar el correo de alguien: a mano, user.controller.js · create/update | superadmin | `users.empresas` |
| update · dar empresas enteras a un admin, o cambiar el correo de alguien | `PATCH /api/users/:id` | cuando dar empresas enteras a un admin, o cambiar el correo de alguien: a mano, user.controller.js · create/update | superadmin | `users.empresas` |
| update · cambiar el rol, los roles de más o «se dedica a colaboraciones» de alguien | `PATCH /api/users/:id` | (no existía) | (ruta nueva) | `users.excepciones` |

## webhook-tokens

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| publicReceive | `POST /api/webhook-tokens/receive/:token` | nada (pública) | cualquiera, sin sesión | — |
| list | `GET /api/webhook-tokens/` | sesión | superadmin, admin, gestor, soporte, project_manager | `webhooks.view` |
| getStatus | `GET /api/webhook-tokens/:id/status` | sesión | superadmin, admin, gestor, soporte, project_manager | `webhooks.view` |
| create | `POST /api/webhook-tokens/` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `webhooks.create` |
| update | `PATCH /api/webhook-tokens/:id` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `webhooks.edit` |
| remove | `DELETE /api/webhook-tokens/:id` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `webhooks.delete` |
| startListening | `POST /api/webhook-tokens/:id/listen` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `webhooks.edit` |
| stopListening | `POST /api/webhook-tokens/:id/listen/stop` | sesión · roleGuard(admin, superadmin, soporte) +superadmin +soporte por el atajo | superadmin, admin, soporte | `webhooks.edit` |

## webhooks-salientes

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| listar | `GET /api/webhooks-salientes/` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.view` |
| ejemplo | `GET /api/webhooks-salientes/ejemplo` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.view` |
| envios | `GET /api/webhooks-salientes/envios` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.view` |
| reenviar | `POST /api/webhooks-salientes/envios/:envioId/reenviar` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.edit` |
| uno | `GET /api/webhooks-salientes/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.view` |
| crear | `POST /api/webhooks-salientes/` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.create` |
| cambiar | `PATCH /api/webhooks-salientes/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.edit` |
| borrar | `DELETE /api/webhooks-salientes/:id` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.delete` |
| prueba | `POST /api/webhooks-salientes/:id/prueba` | sesión · soloRoles(admin, superadmin) | superadmin, admin | `webhooks_salientes.edit` |
| crear · webhooks para todas las empresas | `POST /api/webhooks-salientes/` | cuando webhooks para todas las empresas: a mano, webhooks-salientes.controller.js · esSuperadmin | superadmin | `webhooks_salientes.todas` |
| cambiar · webhooks para todas las empresas | `PATCH /api/webhooks-salientes/:id` | cuando webhooks para todas las empresas: a mano, webhooks-salientes.controller.js · esSuperadmin | superadmin | `webhooks_salientes.todas` |

## whatsapp

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| webhook | `POST /api/whatsapp/webhook` | nada (pública) | cualquiera, sin sesión | — |
| verMedia | `GET /api/whatsapp/media/:mensajeId` | nada (pública) | cualquiera, sin sesión | — |
| listTemplates | `GET /api/whatsapp/templates` | sesión | superadmin, admin, gestor, soporte, project_manager | `whatsapp.plantillas` |
| createTemplate | `POST /api/whatsapp/templates` | sesión | superadmin, admin, gestor, soporte, project_manager | `whatsapp.plantillas` |
| updateTemplate | `PATCH /api/whatsapp/templates/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `whatsapp.plantillas` |
| deleteTemplate | `DELETE /api/whatsapp/templates/:id` | sesión | superadmin, admin, gestor, soporte, project_manager | `whatsapp.plantillas` |
| cola | `GET /api/whatsapp/cola` | sesión | superadmin, admin, gestor, soporte, project_manager | `whatsapp.cola` |
| actividad | `GET /api/whatsapp/actividad` | (no existía) | (ruta nueva) | `reports.view` |
| usuarios | `GET /api/whatsapp/usuarios` | sesión | superadmin, admin, gestor, soporte, project_manager | lo de cada uno |
| formaDeAvisos | `GET /api/whatsapp/forma-avisos` | sesión · soloRoles(soporte, superadmin) | superadmin, soporte | `whatsapp.forma_avisos` |
| olvidarFormaDeAvisos | `DELETE /api/whatsapp/forma-avisos` | sesión · soloRoles(soporte, superadmin) | superadmin, soporte | `whatsapp.forma_avisos` |
| vozOTextoCtrl | `GET /api/whatsapp/voz-o-texto` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| banco | `GET /api/whatsapp/banco` | sesión · a mano: chat.controller.js · sesionesQuePuedeMirar | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` o `whatsapp.supervisar` o `whatsapp.banco` |
| bancoNumeros | `GET /api/whatsapp/banco/numeros` | sesión · a mano: chat.controller.js · sesionesQuePuedeMirar | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` o `whatsapp.supervisar` o `whatsapp.banco` |
| etiquetasDeWhatsapp | `GET /api/whatsapp/etiquetas` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| seguimiento | `GET /api/whatsapp/seguimiento` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| chats | `GET /api/whatsapp/chats` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| abrirChat | `POST /api/whatsapp/chats` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| chat | `GET /api/whatsapp/chats/:id` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| ficha | `GET /api/whatsapp/chats/:id/ficha` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| enviar | `POST /api/whatsapp/chats/:id/enviar` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| adjunto | `POST /api/whatsapp/chats/:id/adjunto` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| traerHistorial | `POST /api/whatsapp/chats/:id/historial` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| reenviar | `POST /api/whatsapp/chats/:id/reenviar` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| noEscribir | `POST /api/whatsapp/chats/:id/no-escribir` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| etiquetarChat | `POST /api/whatsapp/chats/:id/etiqueta` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| registrarLlamada | `POST /api/whatsapp/chats/:id/llamada` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| descargarAdjunto | `POST /api/whatsapp/mensajes/:id/descargar` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| editarMensaje | `PATCH /api/whatsapp/mensajes/:id` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| conexion | `GET /api/whatsapp/conexion` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| sincronizacion | `GET /api/whatsapp/sincronizacion` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| reintentarArchivos | `POST /api/whatsapp/reintentar-archivos` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| emparejar | `POST /api/whatsapp/emparejar` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| desconectar | `POST /api/whatsapp/desconectar` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| sonando | `GET /api/whatsapp/sonando` | sesión | superadmin, admin, gestor, soporte, project_manager, tutor | lo de cada uno |
| sinLeer | `GET /api/whatsapp/sin-leer` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| respuestaLlamada | `GET /api/whatsapp/respuesta-llamada` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| guardarRespuestaLlamada | `POST /api/whatsapp/respuesta-llamada` | sesión · a mano: chat.controller.js · usuarioObjetivo (rol con WhatsApp + casilla usa_whatsapp) | superadmin, admin, gestor, soporte (salvo con «usa_whatsapp» apagado) | `whatsapp.usar` |
| chats · trabajar sobre la sesión de otra persona | `GET /api/whatsapp/chats` | cuando trabajar sobre la sesión de otra persona: a mano, chat.controller.js · usuarioObjetivo (usuarioId ajeno) | superadmin, admin | `whatsapp.supervisar` |
| chat · trabajar sobre la sesión de otra persona | `GET /api/whatsapp/chats/:id` | cuando trabajar sobre la sesión de otra persona: a mano, chat.controller.js · usuarioObjetivo (usuarioId ajeno) | superadmin, admin | `whatsapp.supervisar` |
| enviar · trabajar sobre la sesión de otra persona | `POST /api/whatsapp/chats/:id/enviar` | cuando trabajar sobre la sesión de otra persona: a mano, chat.controller.js · usuarioObjetivo (usuarioId ajeno) | superadmin, admin | `whatsapp.supervisar` |
| createTemplate · plantillas compartidas o de otra persona | `POST /api/whatsapp/templates` | cuando plantillas compartidas o de otra persona: a mano, whatsapp.controller.js · createTemplate/permitida | superadmin, admin, soporte | `whatsapp.plantillas_compartidas` |
| updateTemplate · plantillas compartidas o de otra persona | `PATCH /api/whatsapp/templates/:id` | cuando plantillas compartidas o de otra persona: a mano, whatsapp.controller.js · createTemplate/permitida | superadmin, admin, soporte | `whatsapp.plantillas_compartidas` |
| deleteTemplate · plantillas compartidas o de otra persona | `DELETE /api/whatsapp/templates/:id` | cuando plantillas compartidas o de otra persona: a mano, whatsapp.controller.js · createTemplate/permitida | superadmin, admin, soporte | `whatsapp.plantillas_compartidas` |

## whatsapp-app

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| entrar | `POST /api/whatsapp-app/app/entrar` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| salir | `POST /api/whatsapp-app/app/salir` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| yo | `GET /api/whatsapp-app/app/yo` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| latido | `POST /api/whatsapp-app/app/latido` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| lote | `POST /api/whatsapp-app/app/lote` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| adjunto | `PUT /api/whatsapp-app/app/adjunto` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| sinArchivo | `POST /api/whatsapp-app/app/sin-archivo` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| finEnvio | `POST /api/whatsapp-app/app/fin-envio` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| estadoWhatsapp | `GET /api/whatsapp-app/app/whatsapp/estado` | (no existía) | (ruta nueva) | — |
| conectarWhatsapp | `POST /api/whatsapp-app/app/whatsapp/conectar` | (no existía) | (ruta nueva) | — |
| instalador | `GET /api/whatsapp-app/instalador` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| mia | `GET /api/whatsapp-app/mia` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| generarClave | `POST /api/whatsapp-app/clave` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| anularClave | `DELETE /api/whatsapp-app/clave` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| descargar | `GET /api/whatsapp-app/descarga` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| enlaceDescarga | `GET /api/whatsapp-app/descarga-enlace` | (no existía) | (ruta nueva) | `whatsapp.usar` |
| equipo | `GET /api/whatsapp-app/equipo` | (no existía) | (ruta nueva) | `whatsapp.supervisar` |

## widget

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getConfig | `GET /api/widget/config` | sesión | superadmin, admin, gestor, soporte, project_manager | `widget.view` |
| pulsaciones | `GET /api/widget/pulsaciones` | (no existía) | (ruta nueva) | `widget.view` |
| updateConfig | `PATCH /api/widget/config` | sesión | superadmin, admin, gestor, soporte, project_manager | `widget.edit` |
| updateUserPhone | `PATCH /api/widget/users/:userId/phone` | sesión | superadmin, admin, gestor, soporte, project_manager | `widget.edit` |
| widgetScript | `GET /api/w/whatsapp/:projectIdJs` | nada (pública) | cualquiera, sin sesión | — |
| widgetData | `GET /api/w/data/:projectIdJson` | nada (pública) | cualquiera, sin sesión | — |
| widgetClic | `POST /api/w/clic/:projectId` | (no existía) | (ruta nueva) | — |

## woocommerce

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| getCreds | `GET /api/woocommerce/credentials` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.view` |
| upsertCreds | `PUT /api/woocommerce/credentials` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.edit` |
| deleteCreds | `DELETE /api/woocommerce/credentials` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.edit` |
| listMappings | `GET /api/woocommerce/mappings` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.view` |
| setMappings | `PUT /api/woocommerce/mappings` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.edit` |
| listRuns | `GET /api/woocommerce/runs` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.view` |
| estado | `GET /api/woocommerce/estado` | (no existía) | (ruta nueva) | `woocommerce.view` |
| getCurrentRun | `GET /api/woocommerce/runs/current` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.view` |
| importNow | `POST /api/woocommerce/runs/start` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.sync` |
| autoDiscoverCpts | `POST /api/woocommerce/auto-discover-cpts` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.sync` |
| previewWc | `GET /api/woocommerce/preview` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.view` |
| saveMapping | `PUT /api/woocommerce/mapping` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.edit` |
| scrapePreview | `POST /api/woocommerce/scrape-preview` | sesión · roleGuard(admin, superadmin) +superadmin +soporte por el atajo | superadmin, admin, soporte | `woocommerce.sync` |
| listar | `GET /api/woocommerce/webs-catalogo` | (no existía) | (ruta nueva) | `woocommerce.view` |
| crear | `POST /api/woocommerce/webs-catalogo` | (no existía) | (ruta nueva) | `woocommerce.edit` |
| cambiar | `PATCH /api/woocommerce/webs-catalogo/:id` | (no existía) | (ruta nueva) | `woocommerce.edit` |
| borrar | `DELETE /api/woocommerce/webs-catalogo/:id` | (no existía) | (ruta nueva) | `woocommerce.edit` |
| importar | `POST /api/woocommerce/webs-catalogo/:id/importar` | (no existía) | (ruta nueva) | `woocommerce.sync` |
| listar | `GET /api/woocommerce/orders` | (no existía) | (ruta nueva) | `woocommerce.pedidos` |
| sincronizar | `POST /api/woocommerce/sync/orders` | (no existía) | (ruta nueva) | `woocommerce.pedidos` |
| configurar | `PUT /api/woocommerce/orders-config` | (no existía) | (ruta nueva) | `woocommerce.pedidos` |
| secretoDelAviso | `POST /api/woocommerce/webhook-secret` | (no existía) | (ruta nueva) | `woocommerce.pedidos` |

## zadarma

| Acción | Método y ruta | Qué la protegía | Quién podía | Permiso |
|---|---|---|---|---|
| eco | `GET /api/zadarma/webhook` | (no existía) | (ruta nueva) | — |
| aviso | `POST /api/zadarma/webhook` | (no existía) | (ruta nueva) | — |
| llamar | `POST /api/zadarma/llamar` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| telefono | `POST /api/zadarma/telefono` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| marcar | `POST /api/zadarma/marcar` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| linea | `GET /api/zadarma/linea/:campus` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| seguirLinea | `POST /api/zadarma/linea` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| historial | `GET /api/zadarma/historial` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| estado | `GET /api/zadarma/estado` | (no existía) | (ruta nueva) | `zadarma.llamar` |
| reporte | `GET /api/zadarma/reporte` | (no existía) | (ruta nueva) | `reports.mis_informes` |
| extensiones | `GET /api/zadarma/extensiones` | (no existía) | (ruta nueva) | `integrations.view` |
| guardarExtensiones | `PUT /api/zadarma/extensiones` | (no existía) | (ruta nueva) | `integrations.edit` |
| empresas | `GET /api/zadarma/empresas` | (no existía) | (ruta nueva) | `integrations.view` |
| (anónima) | `PUT /api/zadarma/empresas/:issuerId` | (no existía) | (ruta nueva) | `integrations.edit` |
| (anónima) | `POST /api/zadarma/empresas/:issuerId/probar` | (no existía) | (ruta nueva) | `integrations.edit` |
| (anónima) | `DELETE /api/zadarma/empresas/:issuerId` | (no existía) | (ruta nueva) | `integrations.edit` |
| (anónima) | `GET /api/zadarma/empresas/:issuerId/centralita` | (no existía) | (ruta nueva) | `integrations.view` |
| (anónima) | `GET /api/zadarma/empresas/:issuerId/extensiones` | (no existía) | (ruta nueva) | `integrations.view` |
| (anónima) | `PUT /api/zadarma/empresas/:issuerId/extensiones` | (no existía) | (ruta nueva) | `integrations.edit` |

# Catálogo de permisos

Cada permiso del CRM, agrupado como el menú (`backend/src/modules/permissions/catalogo.js`).
«De serie» son los roles fijos que lo traen; el superadmin los tiene todos. «Necesita» es
lo que pide para tener sentido (editar pide ver).

## Principal

### Prospectos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver prospectos | `leads.view` | Abrir la lista y la ficha de los prospectos (una gestora, solo los suyos). | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear prospectos | `leads.create` | Dar de alta prospectos, uno a uno o en bloque. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `leads.view` |
| Editar prospectos | `leads.edit` | Cambiar datos y estado, apuntar llamadas y recordatorios, fusionar fichas. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `leads.view` |
| Borrar prospectos | `leads.delete` | Borrar un prospecto suyo por prueba, spam o duplicado. | Admin, Soporte | `leads.view` |
| Borrar cualquier prospecto | `leads.delete_cualquiera` | Borrar por cualquier motivo, aunque no sea suyo o tenga ventas. | Admin, Soporte | `leads.delete`, `leads.view` |
| Recuperar prospectos borrados | `leads.restaurar` | Devolver a la lista un prospecto borrado. | Soporte | `leads.view` |
| Asignar prospectos | `leads.assign` | Cambiar la gestora de un prospecto y repartir los que no tienen. | Admin, Soporte, Líder de equipo | `leads.view` |
| Revisar duplicados | `leads.duplicados` | Ver la cola de posibles duplicados y decidir qué se hace con cada uno. | Admin, Soporte | `leads.view` |
| Marcar como spam | `leads.reportar_spam` | Avisar de que un prospecto es spam. | Admin, Soporte | `leads.view` |
| Ver avisos de spam | `leads.spam` | La lista de avisos de spam y cuántos hay. | Admin, Soporte, Project manager | `leads.view` |
| Resolver avisos de spam | `leads.spam_resolver` | Dar por bueno o descartar un aviso de spam. | Soporte | `leads.spam`, `leads.view` |
| Escribir a un prospecto | `leads.enviar_correo` | Mandar un correo desde la ficha. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `leads.view` |
| Exportar para Wasapi | `leads.exportar_wasapi` | Descargar la lista de prospectos con el formato de Wasapi. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `leads.view` |
| Exportar la lista | `leads.export` | Descargar en CSV los prospectos que se ven en pantalla. (solo pantalla) | Admin | `leads.view` |

### Proceso comercial

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver la cola y el seguimiento | `proceso.view` | La cola del día, el seguimiento de fin de mes y los pasos de cada prospecto. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Trabajar la cola | `proceso.trabajar` | Marcar pasos hechos y añadir seguimientos a un prospecto. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `proceso.view` |
| Configurar los pasos | `proceso.configurar_pasos` | Crear, ordenar, editar y quitar los pasos del proceso. | Admin, Soporte | `proceso.view` |
| Replanificar un prospecto | `proceso.replanificar` | Volver a calcular los pasos de un prospecto desde hoy. | Admin, Soporte | `proceso.view` |

### Convocatorias

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver convocatorias | `convocatorias.view` | Las convocatorias, su embudo y a quién se le han ofrecido. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Ofrecer plaza | `convocatorias.ofrecer` | Ofrecer una convocatoria a un prospecto y apuntar su respuesta. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `convocatorias.view` |
| Crear convocatorias | `convocatorias.create` | Abrir una convocatoria nueva. | Admin, Soporte | `convocatorias.view` |
| Editar convocatorias | `convocatorias.edit` | Cambiar fechas, plazas y datos de una convocatoria. | Admin, Soporte | `convocatorias.view` |

### WhatsApp

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Usar su WhatsApp | `whatsapp.usar` | Enlazar su número y atender sus chats desde el CRM. · nunca: Tutor, Colaborador, Tutor redactor · nunca si su rol principal es: Tutor, Colaborador, Tutor redactor, Project manager | Admin, Gestora, Soporte, Líder de equipo |  |
| Supervisar el WhatsApp de otros | `whatsapp.supervisar` | Abrir la sesión de otra persona de sus campus y el banco de mensajes de todas. · nunca: Tutor, Colaborador, Tutor redactor | Admin, Líder de equipo |  |
| Ver el banco de mensajes | `whatsapp.banco` | Buscar en el respaldo de los mensajes de WhatsApp de las personas de sus campus. Solo lectura. · nunca: Tutor, Colaborador, Tutor redactor · nunca si su rol principal es: Tutor, Colaborador, Tutor redactor | Project manager |  |
| Ver la cola de WhatsApp | `whatsapp.cola` | Los prospectos que esperan respuesta por WhatsApp. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Sus plantillas | `whatsapp.plantillas` | Crear y usar sus propias plantillas de mensaje. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Plantillas compartidas | `whatsapp.plantillas_compartidas` | Crear y cambiar las plantillas de todo el equipo, y las de otras personas. | Admin, Soporte | `whatsapp.plantillas` |
| Forma de los avisos | `whatsapp.forma_avisos` | Ver y reiniciar cómo llegan los avisos de WhatsApp (diagnóstico). | Soporte |  |
| Evaluar los chats con IA | `whatsapp.evaluar_ia` | Desde Claude conectado por MCP: leer los chats de la lista de seguimiento de WhatsApp de sus campus y guardar en qué punto se quedó cada uno, la objeción pendiente y un mensaje propuesto. No envía nada. · nunca: Tutor, Colaborador, Tutor redactor | solo superadmin | `mcp.usar` |

### Llamadas (Zadarma)

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Llamar con Zadarma | `zadarma.llamar` | Llamar a sus prospectos por la centralita, con su extensión; la llamada se apunta sola al colgar. · nunca: Tutor, Colaborador, Tutor redactor | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |

### Ventas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver sus ventas | `ventas.view` | Sus cifras: por cliente, por producto, facturado y su evolución. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Registrar una venta | `ventas.registrar` | Apuntar una venta nueva desde Ventas. | Admin, Gestora, Soporte, Líder de equipo | `ventas.view` |
| Ver las ventas del equipo | `ventas.view_equipo` | Las ventas por asesora y la tabla de todo el equipo (el resumen de arriba lo ve cada uno con lo suyo). | Admin, Soporte, Project manager, Líder de equipo | `ventas.view` |
| Metas de venta | `ventas.metas` | Poner y quitar metas (una gestora, solo la suya; un admin, la de su gente). · nunca: Tutor, Soporte, Project manager, Colaborador | Admin, Gestora, Líder de equipo | `ventas.view` |

## Tareas

### Tablero de tareas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver su tablero | `tasks.view_own` | Entrar al tablero y ver las tareas que tiene asignadas. | Admin, Colaborador, Tutor, Tutor redactor |  |
| Ver todo el equipo | `tasks.view_all` | El tablero de cualquiera, «Todo el equipo» y las métricas. | Admin |  |
| Crear tareas | `tasks.create` | Crearse tareas. | Admin, Colaborador, Tutor redactor | `tasks.view_own` |
| Asignar tareas | `tasks.assign` | Asignar o reasignar tareas a otras personas. | Admin | `tasks.view_own` |
| Editar tareas | `tasks.edit` | Cambiar, mover y completar las tareas que puede ver. | Admin, Colaborador, Tutor, Tutor redactor | `tasks.view_own` |
| Archivar tareas | `tasks.delete` | Archivar cualquier tarea y borrar comentarios ajenos. | Admin | `tasks.view_own` |
| Devolver tareas | `tasks.close` | Devolver a «En curso», con un comentario, las tareas hechas o en revisión que puede ver. | Admin | `tasks.view_own` |
| Configurar el tablero | `tasks.manage` | Columnas, áreas y proyectos del tablero. | Admin | `tasks.view_own` |
| Gestionar equipos | `tasks.manage_teams` | Crear, renombrar y archivar equipos del tablero, sus cargos y quién está en cada uno. | Admin | `tasks.view_own` |
| Conectar con GitHub | `tasks.github` | El repositorio, el equipo, el supervisor, los secretos y quién es quién en GitHub. | solo superadmin | `tasks.view_own` |

## Captación

### Email de seguimiento

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver secuencias | `email_sequences.view` | Las secuencias de correo y sus envíos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear secuencias | `email_sequences.create` | Montar una secuencia nueva. | Admin, Soporte | `email_sequences.view` |
| Editar secuencias | `email_sequences.edit` | Cambiar los correos y los tiempos de una secuencia. | Admin, Soporte | `email_sequences.view` |
| Borrar secuencias | `email_sequences.delete` | Quitar una secuencia. | Admin, Soporte | `email_sequences.view` |
| Lanzar y parar secuencias | `email_sequences.lanzar` | Poner a un prospecto en una secuencia o sacarlo. | Admin, Gestora, Soporte, Líder de equipo | `email_sequences.view` |

### Respuesta automática

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver la respuesta automática | `automatizaciones.view` | Las reglas que contestan solas a un prospecto nuevo, su historial y la prueba en seco. | Admin |  |
| Cambiar la respuesta automática | `automatizaciones.edit` | Crear, cambiar, encender y apagar reglas, y reintentar un envío fallido. | Admin | `automatizaciones.view` |

### Plantillas de correo

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver plantillas | `email_templates.view` | Las plantillas de correo y su vista previa. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear plantillas | `email_templates.create` | Una plantilla nueva. | Admin, Soporte | `email_templates.view` |
| Editar plantillas | `email_templates.edit` | Cambiar el texto de una plantilla. | Admin, Soporte | `email_templates.view` |
| Borrar plantillas | `email_templates.delete` | Quitar una plantilla. | Admin, Soporte | `email_templates.view` |

### Formularios

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver formularios | `forms.view` | Los formularios de la web y lo que han recibido. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear formularios | `forms.create` | Conectar un formulario nuevo. | Admin, Soporte | `forms.view` |
| Editar formularios | `forms.edit` | Cambiar un formulario y ponerlo a escuchar. | Admin, Soporte | `forms.view` |
| Borrar formularios | `forms.delete` | Quitar un formulario. | Admin, Soporte | `forms.view` |

### Make

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver escenarios de Make | `make.view` | Las entradas de Make y lo que han entregado. | Admin, Soporte, Project manager |  |
| Crear entradas de Make | `make.create` | Una entrada nueva. | Admin, Soporte | `make.view` |
| Editar entradas de Make | `make.edit` | Cambiarla o renovar su secreto. | Admin, Soporte | `make.view` |
| Borrar entradas de Make | `make.delete` | Quitar una entrada. | Admin, Soporte | `make.view` |

### Webhooks de entrada

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver webhooks | `webhooks.view` | Los webhooks que reciben prospectos y su estado (de sus campus). | Admin, Project manager |  |
| Crear webhooks | `webhooks.create` | Un webhook nuevo. | Admin | `webhooks.view` |
| Editar webhooks | `webhooks.edit` | Cambiarlo o ponerlo a escuchar. | Admin | `webhooks.view` |
| Borrar webhooks | `webhooks.delete` | Quitar un webhook. | Admin | `webhooks.view` |

### Widget web

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el widget | `widget.view` | La configuración del botón de WhatsApp de la web. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Configurar el widget | `widget.edit` | Cambiar el botón y los teléfonos que salen en él. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `widget.view` |

## Publicidad

### Meta Ads

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver Meta Ads | `meta_ads.view` | Cuentas, campañas, anuncios y su rendimiento. | Admin, Soporte, Project manager |  |
| Conectar y sincronizar Meta Ads | `meta_ads.edit` | Conectar cuentas, sincronizarlas y asociar campañas a productos. | Admin, Soporte | `meta_ads.view` |

### Pausar y activar campañas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Pausar y activar campañas | `campanas_control.cambiar` | Desde Meta Ads, pausar o activar una campaña de verdad en la plataforma. Solo donde esté encendido en el campus; queda apuntado quién y cuándo. | solo superadmin |  |
| Encender el control de campañas | `campanas_control.ajustes` | Por campus, permitir (o no) que desde el CRM se pausen y activen campañas. | solo superadmin | `campanas_control.cambiar` |

### Google Analytics

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver Google Analytics | `google_analytics.view` | Visitas por canal y por página de curso, y cuántas acaban en prospecto y en venta. | Admin, Soporte, Project manager |  |
| Sincronizar Google Analytics | `google_analytics.edit` | Traer ya los datos de GA4 de un campus. | Admin, Soporte | `google_analytics.view` |

### Enviar las compras a Meta

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Enviar las compras a Meta | `compras_meta.gestionar` | Por campus, conectar el píxel, encender o apagar el envío de las compras cobradas, ver qué ha salido y reenviar las fallidas. | solo superadmin |  |

### Search Console

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver Tráfico orgánico | `search_console.view` | Clics, impresiones, posición, búsquedas y páginas de Google, y qué páginas de formación no están indexadas. | Admin, Soporte, Project manager |  |
| Sincronizar Search Console | `search_console.edit` | Traer ya los datos de Search Console de un campus. | Admin, Soporte | `search_console.view` |

## Catálogo

### Productos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver productos | `products.view` | El catálogo, sus categorías y sus módulos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear productos | `products.create` | Un producto nuevo. | Admin, Soporte | `products.view` |
| Editar productos | `products.edit` | Datos, imagen y módulos de un producto. | Admin, Soporte | `products.view` |
| Borrar productos | `products.delete` | Quitar un producto. | Admin, Soporte | `products.view` |
| Árbol de categorías | `products.categorias` | Crear, mover y quitar categorías. | Admin, Soporte | `products.view` |
| Exportar el catálogo | `products.export` | Descargar el catálogo. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `products.view` |
| Ver los alumnos de cada formación | `products.alumnos` | Cuántos alumnos activos tiene cada formación, hasta cuándo y cómo van de pagos (una gestora, los suyos). | Admin, Gestora, Soporte, Project manager, Líder de equipo | `conversions.view`, `products.view` |
| Ordenar 1…n los módulos | `products.ordenar_modulos` | Ver las formaciones de sus campus con el orden de los módulos fuera de sitio y renumerarlas 1…n, sin cambiar qué módulo va antes de cuál. | Admin, Soporte | `products.edit`, `products.view` |

### Dossieres

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver dossieres | `dossiers.view` | Abrir el dossier de un producto y su historial. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Subir dossieres | `dossiers.upload` | Subir una versión nueva del dossier. | Admin, Soporte | `dossiers.view` |

### WooCommerce

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver WooCommerce | `woocommerce.view` | La conexión, el mapeo y las importaciones. | Admin, Soporte, Project manager |  |
| Configurar WooCommerce | `woocommerce.edit` | Credenciales y mapeo de campos. | Admin, Soporte | `woocommerce.view` |
| Importar de WooCommerce | `woocommerce.sync` | Lanzar una importación de productos. | Admin, Soporte | `woocommerce.view` |
| Pedidos de WooCommerce | `woocommerce.pedidos` | Ver los pedidos de sus campus, traerlos a mano, encender su sincronización y generar el secreto del aviso (#14). | Admin | `woocommerce.view` |

## Tutores

### Tutores

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Sus cursos y comisiones | `tutores.mis_cursos` | El tutor ve sus colaboraciones, sus cursos y sus comisiones. | Tutor, Tutor redactor |  |
| Mi campus de administración | `tutores.campus_administracion` | Ver en «Mi campus» todos los cursos del Moodle de sus campus: consultas por responder, entregas por corregir y alumnos con su % hecho. Solo lectura; se abre en Moodle. | Admin |  |
| Supervisar tutores | `tutores.supervisar` | Ver, sin tocar nada, a los tutores de sus campus: su «Mi campus» (consultas, entregas por corregir, mensajes y carga), lo que redactan en Moodle y sus tareas de tutora. | solo superadmin |  |
| Gestionar colaboraciones | `tutores.gestionar` | Dar de alta tutores, asignarles cursos, calcular sus comisiones y ver las fichas de los de sus campus. | Admin |  |
| Avisar de comisiones | `tutores.avisar` | Ver el aviso de comisiones y mandarlo al tutor. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Liquidar comisiones | `tutores.liquidar` | Pagar o revertir las comisiones de un tutor (mueve dinero). | Admin | `tutores.gestionar` |
| Ajustes de comisiones | `tutores.ajustes` | Cambiar los porcentajes y reglas de las comisiones, y el buzón de facturación y el nombre con los que sale «Avisar al tutor» en cada empresa de sus campus (con correo de prueba). | Admin | `tutores.gestionar` |
| Contraseña de un tutor | `tutores.contrasena` | Ponerle contraseña nueva a un tutor de sus campus. | Admin | `tutores.gestionar` |
| Correo de un tutor | `tutores.cambiar_correo` | Cambiar el correo de un tutor (es el de su factura). | solo superadmin | `tutores.gestionar` |
| Cursos de Moodle de un tutor | `tutores.cursos_moodle` | Ver en su ficha, campus a campus, los cursos de Moodle en los que está matriculado, con su rol en cada uno y si ese rol cuenta como tutora. Solo lee. | Admin | `tutores.gestionar` |

### Consultas de alumnos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el panel de consultas | `consultas.view` | Las consultas de los alumnos de sus campus, la carga de cada tutor y las métricas de todos. | Admin, Soporte, Project manager |  |
| Gestionar consultas | `consultas.gestionar` | Reasignar una consulta a otro tutor, leer los campus ahora, sincronizar alumnos y el token de cada tutor. | Admin, Soporte | `consultas.view` |
| Atender sus consultas | `consultas.atender` | Su bandeja: responder y cerrar sus consultas, escribir a sus alumnos, su carga de trabajo y sus métricas. | Tutor, Tutor redactor |  |

## Finanzas

### Caja

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el dashboard de finanzas | `accounting.view` | La caja del mes. | Admin, Soporte, Project manager |  |
| Cuentas por cobrar | `accounting.por_cobrar` | Lo pendiente de cobro (una gestora, lo suyo). | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |

### Conversiones

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver conversiones | `conversions.view` | Los que compraron, sus cobros y sus cuotas. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear conversiones | `conversions.create` | Registrar una conversión. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `conversions.view` |
| Editar conversiones | `conversions.edit` | Cambiar los datos de una conversión. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `conversions.view` |
| Borrar conversiones | `conversions.delete` | Quitar una conversión (una gestora, solo las suyas). | Admin, Gestora, Soporte, Project manager, Líder de equipo | `conversions.view` |
| Cobros y cuotas | `conversions.cobros` | Apuntar cobros, generar y pagar cuotas. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `conversions.view` |
| Repartir una venta | `conversions.reparto` | Repartir una venta entre varias gestoras. | Admin, Líder de equipo | `conversions.view` |
| Devoluciones | `conversions.devoluciones` | Apuntar y quitar devoluciones. | Admin, Soporte | `conversions.view` |
| Dar de baja al alumno | `conversions.baja_alumno` | Apuntar en la venta la baja o el desistimiento del alumno (fecha, motivo y nota) y deshacerla. Deja de contar como activo en Formaciones › Alumnos; no anula facturas ni toca Moodle; con «No pagará más», apaga el cobro automático y cancela la suscripción de Stripe. Una gestora, en sus ventas. | Admin, Gestora, Líder de equipo | `conversions.view` |
| Venta sin gestora | `conversions.sin_gestora` | Registrar una venta que no es de nadie: no cuenta en el informe de ninguna gestora. | Admin | `conversions.view` |

### Facturación

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver facturas | `facturas.view` | Facturas, series, emisores y su PDF (una gestora, las suyas). | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear facturas | `facturas.create` | Hacer una factura o una proforma. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Completar datos y marcar entregada | `facturas.completar` | Rellenar los datos fiscales del cliente y marcarla entregada. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Enviar facturas | `facturas.enviar` | Mandar la factura al cliente. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Marcar cobrada | `facturas.cobrar` | Marcar una factura como cobrada. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Cancelar borradores y proformas | `facturas.anular` | Cancelar, con su motivo, una factura sin emitir o una proforma. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Emitir un borrador | `facturas.emitir_borrador` | Darle número a un borrador. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `facturas.view` |
| Poner número al cobrar | `facturas.emitir` | Que el cobro salga facturado y la proforma sin esperar visto bueno. | Admin | `facturas.view` |
| Anular y abonar | `facturas.gestionar` | Anular una emitida con su motivo (sale su abono), abonar (rectificativa), asociar a una venta, corregir facturas y borrar proformas y borradores. Diego, 19/11/2026: también las gestoras, cualquier factura de su campus. | Admin, Gestora, Líder de equipo | `facturas.view` |
| Eliminar una emitida por error | `facturas.eliminar_por_error` | Borrar, con su motivo, una factura emitida por error: solo si no se ha enviado, no tiene cobro y es la última de su serie. Si no, se anula con su abono. Queda en el Registro. | Admin | `facturas.view` |
| Devolver a la cola de facturación | `facturas.devolver_a_cola` | Borrar, con su motivo, una factura mal emitida y sin enviar que es la última de su serie: su cobro vuelve a «Pendientes de facturar» y la buena sale con el mismo número. Una gestora, en sus ventas. Queda en el Registro. | Admin, Gestora, Líder de equipo | `facturas.view` |
| Emitir desde la cola | `facturas.cola` | Emitir los cobros de la cola, cobrar proformas y mover la fecha «al día». | solo superadmin | `facturas.view` |
| Auditoría de facturación | `facturas.auditoria` | Ver el aviso de facturación pausada, auditar y reanudarla con «Marcar como solucionado». | Admin | `facturas.view` |
| Elegir el envío de la factura | `facturas.envio_auto` | «Enviar factura automáticamente: Sí / No» y «Enviar a este correo» al registrar una venta o crear un link, y cambiarlo en la venta. | Admin | `facturas.view` |
| Ver la facturación automática | `facturas.automatica` | Los formularios de datos fiscales (enviados, contestados y vencidos), las facturas que salieron solas y las que esperan revisión. Una gestora, las de sus alumnos. | Admin, Gestora, Líder de equipo | `facturas.view` |
| Configurar la facturación automática | `facturas.automatica_configurar` | Encender/apagar por campus, días de plazo, envío del PDF, revisión de administración y la auditoría (antes solo por el .env, #835). | solo superadmin | `facturas.view` |
| Cambiar fechas | `facturas.editar_fechas` | Cambiar la fecha de emisión y de pago, sin tocar importes. | Admin, Gestora, Líder de equipo | `facturas.view` |
| Editar facturas | `facturas.edit` | Cambiar cualquier dato de una factura. | Admin, Soporte, Gestora, Líder de equipo | `facturas.view` |
| Configurar la facturación | `facturas.configurar` | Empresas emisoras, regímenes, plantillas, series y ajustes. | Admin, Soporte | `facturas.view` |

### Egresos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver egresos | `expenses.view` | Los gastos y sus comprobantes. | Admin, Soporte, Project manager |  |
| Apuntar egresos | `expenses.create` | Un gasto nuevo con su comprobante. | Admin, Soporte | `expenses.view` |
| Editar egresos | `expenses.edit` | Cambiar un gasto. | Admin, Soporte | `expenses.view` |
| Borrar egresos | `expenses.delete` | Quitar un gasto. | Admin, Soporte | `expenses.view` |

### Cuentas por pagar

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver cuentas por pagar | `accounts_payable.view` | Lo pendiente de pago. | Admin, Soporte, Project manager |  |
| Apuntar cuentas por pagar | `accounts_payable.create` | Una deuda nueva. | Admin, Soporte | `accounts_payable.view` |
| Editar y pagar | `accounts_payable.edit` | Cambiarla y apuntar pagos. | Admin, Soporte | `accounts_payable.view` |
| Borrar cuentas por pagar | `accounts_payable.delete` | Quitarla. | Admin, Soporte | `accounts_payable.view` |

### Comisiones del equipo

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver comisiones | `commissions.view` | Las comisiones del equipo comercial y sus reglas. | Admin, Soporte, Project manager |  |
| Recalcular comisiones | `commissions.edit` | Volver a calcular la comisión de una venta. | Admin, Soporte | `commissions.view` |
| Pagar comisiones | `commissions.pagar` | Marcar una comisión como pagada. | Admin, Soporte | `commissions.view` |
| Reglas de comisión | `commissions.reglas` | Crear, cambiar y quitar las reglas. | Soporte | `commissions.view` |

### Nóminas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver nóminas | `payroll.view` | Planes, horas y periodos. | Admin, Soporte, Project manager |  |
| Apuntar horas | `payroll.create` | Registrar horas trabajadas. | Admin, Gestora, Soporte, Líder de equipo |  |
| Gestionar nóminas | `payroll.edit` | Planes, generar, cerrar y pagar periodos, ajustes. | Admin, Soporte | `payroll.view` |
| Borrar en nóminas | `payroll.delete` | Quitar planes, horas y ajustes. | Admin, Soporte | `payroll.view` |

### Pagos de Stripe

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver pagos de Stripe | `stripe.view` | Los cobros por Stripe, y traer los nuevos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Asociar pagos de Stripe | `stripe.edit` | Enlazar un pago con su venta y llevar las disputas. | Admin, Soporte | `stripe.view` |
| Avisos de disputas a dirección | `stripe.avisos_disputas` | Elegir qué correos de dirección reciben el aviso de cada disputa nueva, a punto de vencer o resuelta, de todas las empresas. | solo superadmin | `stripe.edit`, `stripe.view` |
| Apuntar un pago que parece de su venta | `stripe.apuntar_sugerido` | Cuando el CRM avisa de un pago de Stripe sin asociar que parece de una venta suya, apuntarlo en ella con un clic o decir que no es suyo. | Admin, Gestora, Soporte, Líder de equipo | `stripe.view` |

### Cobros de PayPal y del banco

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver cobros de PayPal y del banco | `cobros_externos.view` | Los cobros que entran por PayPal y los abonos de los extractos del banco. | Admin, Soporte, Project manager |  |
| Registrar cobros de PayPal y del banco | `cobros_externos.edit` | Sincronizar PayPal, subir extractos y decidir a qué venta va cada abono dudoso. | Admin, Soporte | `cobros_externos.view` |

### Impagos y suspensiones

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver impagos y suspensiones | `impagos.view` | Las cuotas que vencen hoy, las que se suspenden mañana, los alumnos suspendidos por impago y los reactivados. Una gestora, los suyos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Acordar otra fecha de pago | `impagos.acuerdo` | En la ficha, apuntar un acuerdo con el alumno con una fecha nueva para una cuota: aplaza el aviso y la suspensión y queda quién lo acordó. | Admin, Gestora, Soporte, Líder de equipo | `impagos.view` |
| Suspender ahora o volver a revisar una cuota | `impagos.gestionar` | Suspender ya en Moodle por una cuota vencida, o que una que se dejó sin suspender (cobro sin asociar, fecha rara…) se vuelva a mirar en la siguiente vuelta. | Admin, Soporte | `impagos.view` |
| Encender la suspensión por impago | `impagos.ajustes` | Por campus: apagado, solo avisos o suspender en Moodle; los días de margen, el tope diario y el correo de facturación que ve el alumno. | solo superadmin | `impagos.view` |

### Links de pago

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Crear links de pago | `links_pago.crear` | Crear un link de pago de Stripe para un prospecto o una venta de sus campus, y ver los suyos. | Admin, Gestora, Soporte, Líder de equipo |  |
| Ver los links de todos | `links_pago.ver_todos` | Los links de pago de todas las personas de sus campus (o de su equipo, si lleva uno), los creados directamente en Stripe y vincular sus cobros a una venta. | Admin |  |
| Configurar los links de pago | `links_pago.configurar` | Las reglas de los links de cada campus (descuento máximo, caducidad, cuotas, monedas y códigos promocionales de campaña) y el webhook de su cuenta de Stripe. | Admin |  |
| Cobro automático de cuotas | `links_pago.cobro_automatico` | Activar o quitar en una venta que Stripe cobre solas sus cuotas, en sus fechas, con la tarjeta que guarda el alumno al pagar la primera. | Admin, Gestora, Soporte, Líder de equipo |  |

### Facturas de colaboradores

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Subir su factura | `facturas_colaborador.subir` | «Mi factura»: el colaborador, o la vendedora de la lista, sube la suya del mes. | Colaborador, Tutor redactor |  |
| Ver las facturas | `facturas_colaborador.ver_todas` | Las facturas de los colaboradores de sus empresas. | Admin, Project manager |  |
| Gestionar colaboradores | `facturas_colaborador.gestionar` | Dar de alta colaboradores y reenviarles el enlace. | Admin |  |
| Validar facturas de colaboradores | `facturas_colaborador.validar` | Revisar una factura recibida y darla por buena: solo entonces se puede pagar. | Admin | `facturas_colaborador.ver_todas` |
| Anular facturas de colaboradores | `facturas_colaborador.anular` | Anular una factura recibida. | Admin | `facturas_colaborador.ver_todas` |
| Pagar facturas de colaboradores | `facturas_colaborador.pagar` | Marcarlas pagadas con su justificante. | Admin | `facturas_colaborador.ver_todas` |

### Monitask

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver la actividad de Monitask | `monitask.view` | Horas, % de actividad, proyectos y tareas de cada persona, y el cotejo con las horas de sus facturas (de sus empresas). | Admin |  |
| Ver las capturas de Monitask | `monitask.capturas` | Las capturas de pantalla del día de cada persona (de sus empresas). El CRM no las guarda. | Admin | `monitask.view` |
| Configurar Monitask | `monitask.configurar` | Conectar la cuenta de Monitask, sincronizar y emparejar sus personas con las del CRM. | Admin |  |

### Control de horas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver las horas | `horas.view` | Las horas que mide el contador a cada persona (de sus empresas). | Admin |  |
| Ver las capturas del contador | `horas.capturas` | Las capturas de pantalla de cada persona (de sus empresas). | Admin | `horas.view` |
| Configurar el control de horas | `horas.configurar` | Los ajustes del contador, generales y de cada persona. | Admin |  |
| Usar el contador de horas | `horas.fichar` | Registrar sus horas con el programa, llevar sus tareas y ver sus capturas. | Admin, Colaborador, Tutor redactor |  |

### Integraciones

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver integraciones | `integrations.view` | Los servicios conectados (Stripe, Brevo…). | Admin, Soporte, Project manager |  |
| Configurar integraciones | `integrations.edit` | Conectarlos, probarlos y desconectarlos. | Admin, Soporte | `integrations.view` |
| Conectar Google Analytics y Search Console | `integrations.google` | Subir la cuenta de servicio de Google de un campus, elegir su propiedad de GA4 o de Search Console, probarla y quitarla. | Admin | `integrations.view` |
| Ver la salud de las conexiones | `integrations.salud` | Si cada conexión de sus campus funciona (Stripe, Moodle, WooCommerce, Brevo, Meta, webhooks), con su última señal y el motivo si falla; y comprobarlas ahora. | Admin | `integrations.view` |
| Cambiar el ritmo de llamadas a los campus | `integrations.moodle_ritmo` | Cuántas llamadas a los Moodle salen por segundo y a la vez, cuánto se espera turno, las repeticiones cuando el campus rechaza la conexión y el desfase de las tareas. Vale para todos los campus. | Admin | `integrations.view` |

## Análisis

### Reportes

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver informes | `reports.mis_informes` | Los informes de ventas, prospectos y seguimiento (una gestora, los suyos). | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Ver el resumen general | `reports.view` | El resumen de todo el equipo. | Admin, Soporte, Project manager, Líder de equipo |  |
| Dónde poner el dinero | `reports.dinero` | Ventas y gasto de publicidad por canal y campaña, contra el periodo anterior. | Admin, Project manager | `reports.view` |
| Cambiar el baremo de la tasa de cierre | `reports.editar_baremo` | Los tramos que dicen qué significa cada tasa (buena, regular...) por campus; el general, solo el super admin. | Admin | `reports.view` |
| El puesto de otra gestora | `reports.puesto_ajeno` | Ver en qué puesto va otra gestora del ranking. | Admin, Soporte, Project manager, Líder de equipo | `reports.mis_informes` |
| Informe mensual para la gestoría | `reports.informe_mensual` | Ver y bajar el informe de ventas del mes por equipo y por comercial, y el ZIP con las facturas emitidas de una empresa. | Admin, Project manager, Líder de equipo | `reports.view` |

### Feedback

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver feedback | `feedback.view` | El panel y las respuestas de los clientes. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Enviar la encuesta | `feedback.enviar` | Mandar, o no, la encuesta revisada a un cliente. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `feedback.view` |
| Exportar las respuestas | `feedback.exportar` | Bajar en CSV las respuestas filtradas: fecha, campus, gestora, motivo, puntuación y comentario, sin datos de contacto. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `feedback.view` |

### Análisis IA

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Generar análisis IA | `reports_ia.generar` | Pedir un análisis nuevo y exportarlo. | Admin, Soporte |  |

## Clientes

### Clientes

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver clientes | `clients.view` | La lista de clientes. (solo pantalla) | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Vender a un cliente | `clients.create` | Registrar otra compra de un cliente. (solo pantalla) | Admin, Gestora, Project manager, Líder de equipo | `clients.view` |
| Editar clientes | `clients.edit` | Cambiar los datos de un cliente. (solo pantalla) | Admin, Gestora, Project manager, Líder de equipo | `clients.view` |
| Borrar clientes | `clients.delete` | Quitar un cliente. (solo pantalla) | Admin | `clients.view` |
| Exportar clientes | `clients.export` | Descargar en CSV los clientes que se ven. (solo pantalla) | Admin | `clients.view` |

### Solicitud de admisión

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver solicitudes de admisión | `matriculas.view` | Las solicitudes de admisión de sus campus, con sus datos y sus documentos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear solicitudes de admisión | `matriculas.create` | Una solicitud de admisión nueva. | Admin, Gestora, Soporte, Líder de equipo | `matriculas.view` |
| Editar solicitudes de admisión | `matriculas.edit` | Cambiar datos y subir documentos. | Admin, Gestora, Soporte, Líder de equipo | `matriculas.view` |
| Cambiar el estado | `matriculas.cambiar_estado` | Validar, rechazar o cerrar una solicitud de admisión. | Admin, Soporte | `matriculas.view` |
| Borrar solicitudes de admisión | `matriculas.delete` | Quitar una solicitud de admisión. | Admin, Soporte | `matriculas.view` |

### Apostillas de La Haya

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver apostillas | `apostillas.view` | Las apostillas de sus campus, sus cifras y su paso, y el bloque en la ficha del cliente y de la venta. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Gestionar apostillas | `apostillas.edit` | Cambiar el paso, quién la lleva, el envío y las notas, y subir y abrir sus documentos (una gestora, solo las de sus clientes y ventas). | Admin, Gestora, Líder de equipo | `apostillas.view` |
| Crear y enlazar apostillas | `apostillas.asociar` | Crear una apostilla a mano y enlazar las «Sin asociar» con su cliente y su venta. | Admin | `apostillas.view` |
| Configurar el aviso de atascadas | `apostillas.config` | A los cuántos días en el mismo paso avisa la campana, en sus campus. | Admin | `apostillas.view` |

### Diplomas (Certifex)

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver diplomas | `diplomas.view` | La pantalla Diplomas en solo lectura (de sus campus). | Admin, Project manager |  |
| Emitir diplomas | `diplomas.emit` | Revisar los datos (nombre, DNI, correo, formación), pasar a pendientes, aprobar y emitir, enviar el diploma al alumno y crear uno nuevo, en sus campus. Rechazar, corregir y revocar, no. | Admin |  |
| Ver emisiones y firmas | `diplomas.view_emisiones` | El historial de emisiones, las formaciones y las firmas. | Admin, Project manager | `diplomas.view` |
| Aprobar y emitir | `diplomas.aprobar` | Aprobar, rechazar y emitir diplomas, y crear uno nuevo. | Admin | `diplomas.view` |
| Corregir diplomas | `diplomas.edit` | Corregir datos, subir la firma y sincronizar formaciones. | Admin | `diplomas.view` |
| Avisar al alumno | `diplomas.avisar` | Mandar el aviso de diploma emitido o rechazado. | Admin | `diplomas.view` |
| Revocar diplomas | `diplomas.revocar` | Anular un diploma ya emitido. | Admin | `diplomas.view` |
| Revertir diplomas | `diplomas.revertir` | Anular el número de un diploma emitido desde el CRM y aún sin enviar, para corregirlo y volver a emitirlo: vuelve a «Aprobados sin diploma» y sale con otro número. | Admin | `diplomas.view` |
| Diploma para imprenta | `diplomas.imprenta` | Descargar el diploma en formato de imprenta. | Admin | `diplomas.view` |

### Consultas de Certifex

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver consultas | `certifex_consultas.view` | Lo que escriben los centros desde la web de Certifex. | Admin, Soporte, Project manager |  |
| Responder consultas | `certifex_consultas.edit` | Marcar una consulta como atendida. | Admin, Soporte | `certifex_consultas.view` |

## Conexión

### MCP (Claude)

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Usar el MCP | `mcp.usar` | Conectar su Claude al CRM con su URL personal. · nunca: Tutor, Tutor redactor, Colaborador · nunca si su rol principal es: Tutor, Tutor redactor, Colaborador | Admin |  |
| Administrar el MCP | `mcp.administrar` | Dar o quitar el MCP a personas de sus campus y ver qué se ha consultado. | Admin |  |
| Apagar el MCP | `mcp.supervisar` | El interruptor de emergencia y rechazar conexiones ajenas. | solo superadmin |  |
| Cambiar prospectos desde Claude | `mcp.escribir_prospectos` | Desde Claude conectado por MCP: poner la formación de interés, mover el paso o el próximo contacto, reasignar y unir duplicados de los prospectos de sus campus, con nota en la ficha. No crea ni borra prospectos. · nunca: Tutor, Colaborador, Tutor redactor | solo superadmin | `mcp.usar`, `leads.edit` |
| Asociar cobros desde Claude | `mcp.asociar_cobros` | Desde Claude conectado por MCP: asociar un cobro de Stripe a su alumno y marcar la cuota como pagada, y deshacerlo. No emite facturas, no reembolsa y no crea ventas. · nunca: Tutor, Colaborador, Tutor redactor | solo superadmin | `mcp.usar`, `stripe.edit` |

### Conectores

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver conectores | `connectors.view` | Los conectores de sus campus. | Admin, Project manager |  |
| Crear conectores | `connectors.create` | Un conector nuevo. | Admin | `connectors.view` |
| Editar conectores | `connectors.edit` | Cambiarlo, probarlo e importar. | Admin | `connectors.view` |
| Borrar conectores | `connectors.delete` | Quitar un conector. | Admin | `connectors.view` |
| Conectores de todo el sistema | `connectors.sistema` | Conectores que valen para todas las empresas. | solo superadmin | `connectors.view` |

### Moodle

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el Moodle de los campus | `moodle.view` | Los cursos, alumnos y recursos del Moodle de cada campus. Solo lectura. | Admin, Project manager |  |
| Suspender y reactivar a un alumno | `moodle.suspender` | Desde su ficha, suspender la cuenta de un alumno en el Moodle de su campus, con un motivo, y volver a activarla. No borra nada. Solo donde esté encendido en el campus. | Admin, Soporte |  |
| Encender la suspensión a mano | `moodle.suspender_ajustes` | Por campus, permitir (o no) que se suspenda a un alumno desde su ficha. | solo superadmin |  |
| Conectar un Moodle | `moodle.conectar` | Guardar o quitar el token de un campus. | solo superadmin | `moodle.view` |
| Unir productos con cursos de Moodle | `moodle.cursos_producto` | Elegir, cambiar o quitar el curso de Moodle de cada producto de sus campus. | Admin, Soporte |  |
| Crear cursos en Moodle | `moodle.crear_cursos` | Crear o actualizar en el Moodle de sus campus el curso de una formación, con una sección por módulo. | Admin, Soporte |  |
| Subir contenido a los módulos | `moodle.subir_contenido` | Subir a los módulos de los cursos del Moodle de sus campus archivos, vídeos, enlaces, páginas, tareas, H5P y SCORM. Solo añade: no borra ni cambia lo que ya hay. | Admin, Soporte, Tutor redactor |  |

### Webhooks de salida

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver webhooks de salida | `webhooks_salientes.view` | Los avisos que el CRM manda a otros sistemas y sus envíos. | Admin, Project manager |  |
| Crear webhooks de salida | `webhooks_salientes.create` | Uno nuevo. | Admin | `webhooks_salientes.view` |
| Editar webhooks de salida | `webhooks_salientes.edit` | Cambiarlo, probarlo y reenviar. | Admin | `webhooks_salientes.view` |
| Borrar webhooks de salida | `webhooks_salientes.delete` | Quitarlo. | Admin | `webhooks_salientes.view` |
| Para todas las empresas | `webhooks_salientes.todas` | Webhooks que valen para todas las empresas. | solo superadmin | `webhooks_salientes.view` |

## Sistema

### Novedades

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver novedades | `novedades.view` | Lo que trae cada versión del CRM. | Admin, Gestora, Soporte, Project manager, Tutor, Líder de equipo |  |
| Ver a quién llegó | `novedades.envios` | A quién se ha mandado cada versión. | Admin, Soporte, Project manager | `novedades.view` |
| Mandar novedades | `novedades.enviar` | Mandar el correo de una versión. | Soporte | `novedades.view` |

### Mensajes internos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Usar los mensajes | `mensajes.usar` | Escribirse con el resto del equipo. | Admin, Gestora, Soporte, Project manager, Tutor, Líder de equipo |  |

### Peticiones de acceso

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Pedir acceso o permiso | `accesos.pedir` | Pedir un alta, un permiso, un campus o Claude: queda como ticket de Soporte para que lo prepare soporte. | Admin, Gestora, Soporte, Project manager, Tutor, Colaborador, Tutor redactor, Líder de equipo |  |
| Ver las peticiones de acceso | `accesos.view` | Las peticiones de acceso del equipo (un admin, las de sus campus). | Admin, Soporte |  |
| Gestionar las peticiones de acceso | `accesos.gestionar` | Marcarlas en preparación, hechas o rechazadas y contestar a quien las pidió. | Admin, Soporte | `accesos.view` |

### Soporte

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Atender tickets de Soporte | `soporte.gestionar` | Responder los tickets, escribir notas internas y cambiarles el estado (en curso, resuelto, cerrado). | Admin, Soporte |  |

### Solicitudes de cambio

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver solicitudes | `change_requests.view` | Las solicitudes de cambio y sus adjuntos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Pedir un cambio | `change_requests.create` | Abrir una solicitud. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `change_requests.view` |
| Editar solicitudes | `change_requests.edit` | Cambiarla y adjuntar. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `change_requests.view` |
| Aprobar solicitudes | `change_requests.approve` | Firmar la aprobación. | Admin, Gestora, Soporte, Project manager, Líder de equipo | `change_requests.view` |
| Borrar solicitudes | `change_requests.delete` | Quitar una solicitud. | Admin, Soporte, Project manager | `change_requests.view` |
| Reabrir solicitudes | `change_requests.reopen` | Volver a abrir una cerrada. | Admin, Soporte, Project manager | `change_requests.view` |

### Incidencias

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver incidencias | `incidencias.view` | Las incidencias y sus cifras (una gestora, solo las suyas). | Admin, Gestora, Soporte, Líder de equipo |  |
| Registrar incidencias | `incidencias.create` | Registrar una incidencia nueva con sus adjuntos. | Admin, Soporte | `incidencias.view` |
| Editar incidencias | `incidencias.edit` | Cambiar una incidencia, cerrarla o reabrirla. | Admin, Soporte | `incidencias.view` |

### Registro

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el registro | `registro.view` | Quién cambió qué y cuándo (lo de sus campus). | Admin, Soporte, Project manager |  |
| Ver lo del sistema en el registro | `registro.sistema` | Lo que no es de ningún campus: errores y tareas programadas. | Soporte | `registro.view` |

### Correos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver correos | `correos.view` | Los correos que llegan a los buzones (los de sus campus). | Admin, Soporte, Project manager |  |
| Traer correos | `correos.sincronizar` | Leer ahora los buzones, sin esperar a la siguiente vuelta. | Admin, Soporte | `correos.view` |
| Conectar buzones | `correos.buzones` | Conectar, probar, cambiar y quitar los buzones de correo que lee la Bandeja. Un admin, los de sus campus. | Admin, Soporte | `correos.view` |

### Estado del sistema

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver el estado | `status.view` | Errores, piezas y correos del sistema. | Admin, Soporte, Project manager |  |
| Apuntar incidencias | `status.edit` | Abrir y cerrar incidencias y cambiar el estado de cada pieza. | Admin, Soporte | `status.view` |

### Módulos y tareas programadas

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver los módulos y las tareas programadas | `tareas_programadas.view` | Qué módulos están encendidos y de dónde sale; qué tareas, cada cuánto van, a qué hora, y cuándo corrieron por última vez y cómo les fue. | solo superadmin |  |
| Cambiar los módulos y las tareas programadas | `tareas_programadas.edit` | Encender o apagar cada módulo (también lo que aún está en pruebas, como el cobro automático) y cada tarea, cada cuánto va y la hora de sus avisos, sin reiniciar el servidor. | solo superadmin | `tareas_programadas.view` |

### Correos a los tutores

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Levantar o poner el freno de correos a tutores | `correos_tutores.edit` | Quitar el freno para que a los tutores les salgan los correos del CRM (bienvenida, código para cambiar su correo, «Avisar al tutor», avisos de consultas…) o volver a ponerlo. Vale en el siguiente envío, sin reiniciar, y queda en el Registro. | solo superadmin | `tareas_programadas.view` |

### Claves y variables

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver claves | `credentials.view` | Qué claves hay, sin verlas, y su registro. El admin, las de sus campus. | Admin, Soporte, Project manager |  |
| Guardar claves | `credentials.edit` | Guardar, probar y quitar claves de servicios. | Soporte | `credentials.view` |

### Documentos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver documentos | `documents.view` | Los documentos generados y descargarlos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Generar documentos | `documents.create` | Generar, regenerar y reenviar documentos. | Admin, Soporte | `documents.view` |
| Numeración | `documents.numeracion` | Ver y cambiar el siguiente número. | Admin, Soporte | `documents.view` |
| Borrar documentos | `documents.delete` | Quitar un documento. | Admin, Soporte | `documents.view` |
| Auditoría de documentos | `documents.auditar` | Quién generó y descargó cada documento. | Soporte, Project manager | `documents.view` |

### Avisos del sistema

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver los avisos del sistema | `avisos_sistema.view` | A quién llegan los avisos de soporte y suscripciones, la lista blanca de pruebas, y de dónde sale cada valor. | solo superadmin |  |
| Cambiar los avisos del sistema | `avisos_sistema.edit` | A quién llegan los avisos de soporte y suscripciones, la lista blanca de pruebas, y si sale el resumen semanal de tutores, sin tocar el servidor. | solo superadmin | `avisos_sistema.view` |

## Configuración

### Usuarios

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver usuarios | `users.view` | La lista del equipo y su disponibilidad. | Admin, Soporte, Project manager |  |
| Crear usuarios | `users.create` | Dar de alta a alguien (con su bienvenida por correo). | Admin, Soporte | `users.view` |
| Editar usuarios | `users.edit` | Datos, campus, disponibilidad y reactivar. | Admin, Soporte | `users.view` |
| Desactivar usuarios | `users.delete` | Dar de baja a alguien. | Admin, Soporte | `users.view` |
| Permisos de cada persona | `users.excepciones` | Dar o quitar permisos sueltos a personas de sus campus, y su rol a medida. | Admin | `users.view` |
| Contraseña de otros | `users.contrasena` | Ponerle contraseña a otra persona (un admin, a tutores de sus campus). | Admin | `users.view` |
| Empresas enteras y correos | `users.empresas` | Dar empresas enteras a un admin y cambiar el correo de alguien. | solo superadmin | `users.view` |
| Aviso de cambio de correo | `users.aviso_correo` | Ver el aviso que recibe quien cambia de correo. | solo superadmin | `users.view` |
| Desbloquear correos en Brevo | `users.brevo_desbloquear` | Sacar de la lista de bloqueados de Brevo el correo de alguien del equipo para que vuelvan a llegarle los avisos. | Admin | `users.view` |
| Cambios de correo | `users.cambios_correo` | Ver en la ficha el cambio de correo que alguien tiene pendiente (a qué dirección, hasta cuándo, intentos) y los anteriores, y anularlo. Nunca el código. | Soporte | `users.view` |

### Equipos comerciales

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Equipo comercial de una administradora | `equipos.gestionar` | Decidir qué gestoras tiene a su cargo una administradora. | solo superadmin | `users.view` |
| Ver a su equipo | `equipos.su_equipo` | Las gestoras de su equipo comercial en los desplegables (filtros, reasignar, la cola), sin entrar en Usuarios. | Líder de equipo |  |

### Roles y permisos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver roles | `roles.view` | Qué trae cada rol y los roles a medida. | Admin, Project manager |  |
| Cambiar roles | `roles.edit` | Cambiar lo que trae un rol fijo y crear o cambiar roles a medida (para todas las empresas), sin darles lo que uno no tiene. | Admin | `roles.view` |

### Proyectos

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver proyectos | `projects.view` | Los campus, sus empresas y sus atajos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Crear proyectos | `projects.create` | Un campus o una empresa nueva. | Soporte | `projects.view` |
| Configurar proyectos | `projects.edit` | Datos de un campus y su clave de webhook. | Soporte | `projects.view` |

### Canales

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver canales | `channels.view` | Los canales de entrada de cada campus. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Configurar canales | `channels.edit` | Crear, cambiar y quitar canales. | Admin, Soporte | `channels.view` |

### Campos personalizados

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver campos | `field_defs.view` | Los campos de más de cada campus. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Configurar campos | `field_defs.edit` | Crear, ordenar y quitar campos. | Admin, Soporte | `field_defs.view` |

### Instalación

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Ver la instalación | `installation.view` | Qué módulos del CRM están encendidos. | Admin, Gestora, Soporte, Project manager, Líder de equipo |  |
| Encender módulos | `installation.edit` | Encender y apagar módulos del CRM. | Soporte | `installation.view` |

### Su cuenta

| Permiso | Clave | Qué deja hacer | De serie | Necesita |
|---|---|---|---|---|
| Cambiar su correo | `cuenta.cambiar_correo` | Cambiar el correo con el que entra, con un código que le llega a la dirección nueva. | Admin, Gestora, Soporte, Tutor, Project manager, Colaborador, Tutor redactor, Líder de equipo |  |

## Dentro del código, que ya preguntan a un permiso

| Módulo | Dónde | Qué decide |
|---|---|---|
| tasks | tasks.service.js · permisosDe (buildPermissionsMap) | cada acción del tablero mira su clave tasks.* (ver todo, ver lo suyo, crear, asignar, editar, borrar, aprobar, configurar) |

## Alcance: sobre qué datos (no son permisos)

| Módulo | Dónde | Qué decide |
|---|---|---|
| leads | lead.controller.js · list, quickCounts, revisar, stats, exportWasapi, exigirQueSeaSuyo | la gestora solo ve y toca sus prospectos (responsable) |
| leads | lead.service.js · updateInteraction/deleteInteraction | la gestora solo edita sus propias interacciones |
| conversions | conversion.controller.js · list, cuotas, filas, removePayment, remove, listProductos | la gestora solo ve y toca sus ventas |
| sales | sales.controller.js · topProducts, facturado, desglose | la gestora solo cuenta sus ventas |
| sales | sales.goals.js · setGoal/deleteGoal | la gestora solo pone y borra su propia meta |
| accounting | accounting.controller.js · receivable | la gestora solo ve lo suyo |
| invoices | invoices.controller.js · list | la gestora solo ve sus facturas; filtrar por empresa, solo admin |
| feedback | feedback.controller.js · exigirQueSeaSuyo | la gestora solo toca el correo de sus prospectos |
| whatsapp | whatsapp.controller.js · cola; chat.controller.js · usuarios | la gestora, su cola y su sesión |
| proceso | proceso.controller.js · deQuienEsLaCola; proceso.ambito.js | de quién es la cola y qué campus entran |
| notifications | notifications.service.js · visibilityClause | qué avisos ve cada uno |
| (todo el CRM) | shared/utils/ambito.js · veTodoElCrm, proyectosDelAmbito; projectAccess | superadmin y soporte ven todos los campus; el resto, los suyos |
| users | user.controller.js · uploadAvatar/deleteAvatar; user.views.controller.js · canEdit | cada uno su foto y su vista; el superadmin, la de cualquiera |
| mcp | mcp.controller.js · cambiarAcceso; mcp.model.js · listarPersonas | el admin, solo personas de sus campus |
| expenses | expense.service.js | gastos de los campus de cada uno |
| certifex | certifex.alcance.js | diplomas de los campus de cada uno |
| tutores | tutor.controller.js · exigirTutorDeMisCampus | fichas de tutores de sus campus |
| facturas-colaborador | facturas-colaborador.service.js · ambitoDe | facturas de las empresas de sus campus |
| consultas | consultas.controller.js · exigirVer, escribirAlAlumno | cada consulta, su tutor; administración, las de sus campus (superadmin y soporte, todas) |
| webhook-tokens | token.controller.js · comprobarCampus | cada admin, los webhooks de sus campus; el superadmin, todos |
