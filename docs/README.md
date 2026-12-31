# Documentación CRM ISEIE — doc único

> **Fuente de verdad del esquema:** `backend/migrations/*.sql` — todos los SQL ejecutados, en orden.
> Único documento de referencia; el resto se consolidó aquí (historial en git).

## Deploy y ramas (al día el 09/10/2026)

**Ramas.** `main` = **producción**, con la etiqueta de cada versión (`v2.0.0`, `v2.0.1`). `staging` = **pruebas** (crm.iseie.com/staging), independiente de `main`. Hasta el 29/09 producción y staging salían de la misma rama (`actualizar-main-15sep`); ya no. Lo nuevo entra por `staging`; cuando Diego lo aprueba pasa a `main` con un **pull request** (`gh pr create` + `gh pr merge --admin`). El gancho `pre-push` no deja empujar a `main` ni a `feat/angel|fabian|diego`.

**Versiones.** Los dos CRM llevan el mismo número de versión desde v2.7.0 (Diego, 18/11/2026). Cada salida a producción sube los dos a la vez (v2.7.1, v2.7.2…), aunque uno lleve menos cambios que el otro, con la misma etiqueta `vX.Y.Z` en cada repo. La web enseña ese número: lo saca de la etiqueta o del título de la fusión al compilar (`frontend/scripts/versionDeLaApp.js`).

| | Producción | Pruebas |
|---|---|---|
| Web | https://crm.iseie.com | https://crm.iseie.com/staging |
| Rama | `main` | `staging` |
| Backend | `/opt/crm-iseie` · PM2 `crm-iseie-api` :3005 | `/opt/crm-iseie-staging` · PM2 `crm-iseie-api-staging` :3006 |
| Frontal | `/var/www/crm-iseie` (sin `/frontend`) · `npm run build` | `/var/www/crm-iseie-staging` · `VITE_BASE_PATH=/staging/ npm run build -- --mode staging` |
| Base | `crm_iseie` | `crm_iseie_staging` |

VPS `72.60.90.135`. PM2 corre como **root** (`sudo pm2 …`).

**Subir el backend.** El código sale de la rama (`git archive <rama> backend/src …`), nunca de ficheros sueltos. Antes de reiniciar se carga la app entera sin escuchar (`NODE_ENV=test node --env-file=.env -e "import('./src/app.js')"`). Luego `sudo pm2 restart` y `/api/health`.
**Subir el frontal.** Comprobar en `dist/index.html` que las rutas son las del entorno (`/assets/` o `/staging/assets/`). `.env.production` no está en git: lleva `VITE_BETA_MODE=true` y, desde la 2.0.0, `VITE_PROCESO_EN_PRUEBAS=true`.
**Migraciones.** Como `postgres`, con su GRANT a `crm_iseie_user`, y comprobando el catálogo después. **Después de cada tanda, `scripts/dar-propiedad-a-crm-user.sql`** sobre la misma base (#71): lo que crea `postgres` nace suyo y las bases se separan. Es idempotente y el destino es el dueño de la base (`crm_iseie_user`). Copias antes de subir en `/var/backups/crm-iseie/`. La copia diaria automática de la base, la purga de los `.tgz` viejos y la rotación de logs: [copias-de-la-base.md](copias-de-la-base.md) (#361).

**Interruptores del `.env` de producción** (09/10): `NOVEDADES_AUTO=0` desde la 2.1.0 (las Novedades se mandan a mano) · `MCP_CODIGO_OBLIGATORIO=true` · `FEEDBACK_DIA7_INICIO=2026-09-29` · `PASO_VENCIDO_DISABLED=1` · correos del equipo encendidos · `LEAD_SIN_TOCAR_DISABLED=1`.
**Paridad:** MultiCRM (https://360crm.tech/crm, repo `CRM`) tiene las mismas funciones; aquí las rutas son `/leads` donde allí es `/prospectos`. Desde la 2.1.0 el MCP de Claude también está aquí. Lo que todavía es distinto, con su decisión o su pregunta, está en `docs/PARIDAD-ENTRE-CRMS.md` (al día el 15/10: Certifex · Diplomas, Registro y Mensajes ya están aquí; Sistema › Correos, no).
**Diseño** (#1030): `docs/DISENO.md` reúne las reglas del diseño, las mismas en los dos CRM. `node scripts/reglas-diseno.cjs` cuenta lo que se las salta en la rama.

**Permisos** (#230, gemela de CRM#423): cada ruta pide un permiso del catálogo (`backend/src/modules/permissions/catalogo.js`, la única lista; se reparte en Configuración › Roles y en «Ver permisos» de cada usuario). El catálogo de ISEIE lleva solo lo que ISEIE tiene. `docs/PERMISOS.md` es el inventario de cada ruta —qué la protegía antes, quién podía y qué permiso pide ahora— y el catálogo entero, **generado** con `npm run permisos:inventario` (backend); no se edita a mano.
**Al desplegar #230 (migraciones 238 y 239; en MultiCRM son la 221 y la 222):** 1) antes de migrar, `node scripts/comparar-permisos.mjs --simular` contra la base del entorno: aplica la 238 y la 239 dentro de una transacción, compara a cada persona activa acción por acción (antes ↔ después) y lo deshace todo; tiene que acabar con **0 sin explicar** (las diferencias explicadas son los cambios de `inventario/cambios-aprobados.js`). 2) Migrar la 238 y la 239 (se pueden pasar dos veces). 3) `node scripts/comparar-permisos.mjs` (solo lee): otra vez 0 sin explicar. `--detalle` lista cada diferencia. Lo que la 239 archiva queda en `permisos_inertes_archivo`; cada cambio de permisos, en `permisos_registro`.
**nginx** (#193, 07/10): el registro de accesos tapa la llave del MCP (`crm_mcp_***`) con el formato `crm_seguro` (`/etc/nginx/conf.d/crm-registro-seguro.conf`). Las copias del sitio van a la carpeta de copias, **nunca** dentro de `sites-enabled`: nginx carga todo lo que hay ahí.

**Versiones y arreglos urgentes** (09/10). `v2.1.0` en producción desde el 07/10 (etiqueta en `main`). Un arreglo que tiene que llegar a producción sin esperar a la versión siguiente va **solo**: rama `hotfix/<nombre>` sacada de `origin/main`, `git cherry-pick -x` del commit que ya entró en `staging`, pull request a `main` y despliegue desde `main`. Así no se arrastra lo que está en pruebas (el 08 y el 09/10: el ranking por lo cobrado, la paginación de Facturas de ISEIE y la checklist manual). `staging` siempre lleva todo lo de `main` y algo más; nunca al revés.
**Comprobar qué corre de verdad un servidor:** el md5 de cada `.js` de `backend/src` (quitando los `\r`) contra el de la rama. El 09/10 los cuatro entornos daban 0 ficheros distintos.

**Lo que no está aprobado para producción** va detrás de `SOLO_EN_PRUEBAS` en el frontal (verdadero en local y en el entorno de pruebas, falso en producción): no sale ni en el menú ni por la dirección. El 09/10: Tareas (#210), Convocatorias y Certificaciones (Certifex). Para aprobar una pantalla, se quita de detrás de la bandera.

**Checklist del proceso comercial** (09/10). Es **manual**: un paso solo sale hecho si la gestora lo marca (guarda quién y cuándo). Si ya hay un contacto apuntado que lo daría, lleva la marca «contactado», pero sigue por hacer. «+ Seguimiento» añade el 5, el 6… (`POST /proceso/lead/:leadId/seguimiento`). La cola del día no cambia: sigue sacando a quien ya se contactó según la regla de un paso por contacto y día.

**Correo de «¿por qué has desistido?»** (09/10). Sale en **un solo caso**: tras **7 días sin ninguna interacción** (de cualquier tipo, también una nota), con un primer contacto y sin comprar. Ya no sale al descartar a alguien. `FEEDBACK_DIA7_INICIO` sigue mirando el primer contacto.

**Resumen del día de dirección:** a las 19 del reloj del servidor (`RESUMEN_HORA`, las 21:00 de Madrid). La tarea mira cada 30 minutos y la primera vez a los 30 minutos de arrancar: **no reiniciar la API entre las 21:31 y las 22:00 de Madrid**, o ese día no sale. El reporte semanal sale los lunes. Un superadmin recibe todas las empresas, tenga o no campus asignados.


## Certifex: enlace en producción (#272, traído de MultiCRM el 15/10)

El mismo panel que MultiCRM (paridad). Certifex emite los diplomas; el CRM decide **quién** lo recibe y **cuándo** se le avisa. Pantallas: Matrículas → **Certificaciones** (Emisiones y Consultas de la web) y Matrículas → **Diplomas** (lo que piden los alumnos desde Moodle; también en el menú, Clientes → Diplomas). Solo admin y superadmin aprueban, emiten, envían, corrigen y revocan; soporte ve las Consultas.

**Lo que hace el CRM y lo que no.** Emitir **no** manda correo: el diploma queda «pendiente de aviso» y alguien lo envía con «Enviar diploma al alumno» después de ver el PDF. Rechazar tampoco avisa: el aviso de rechazo es otro botón. Un nombre mal escrito se **corrige** (mismo número y mismo QR), no se revoca. Al emitir, el CRM manda el **programa oficial** de la formación vendida (horas de `products.horas`, temario de `product_modules` y modalidad del catálogo) si la encuentra sin dudas: el campus de Certifex (ISEIE) tiene que casar con **un** proyecto del CRM por nombre o slug, y la venta, con el nombre del curso de Moodle. «Sincronizar módulos con el producto» (#312) rellena `product_modules` leyendo «Módulo N: título» de la página del curso (`backend/src/modules/products/temario.js`). El CRM nunca enseña un enlace a una dirección local (#334): si Certifex devuelve `localhost` o una IP privada, el panel lo avisa en vez de pintar el enlace.

**Variables — backend (`.env` del servidor, nunca en el frontal):** `CERTIFEX_API_URL`, `CERTIFEX_CRM_CLAVE` (la clave de este CRM, `cfx_crm_…`, la de `--nombre=CRM-ISEIE --centros=ISEIE`), `CERTIFEX_PUBLICO_URL` (opcional) y `CERTIFEX_WEBHOOK_SECRETO` (con el que Certifex entrega `POST /api/certifex/consultas`, `/solicitudes` y `/completados`; sin él, 404; con otro, 401).

**Interruptor — frontal:** `VITE_CERTIFEX_PANEL=1` enseña Certificaciones y Diplomas (`frontend/src/shared/lib/certifexPanel.ts`). Sin ponerla vale lo que `SOLO_EN_PRUEBAS`: **apagado en producción**, encendido en local y en /staging; `=0` lo apaga también en pruebas. Se lee al compilar.

**Migraciones:** `173_certifex_consultas.sql` (la 186 de MultiCRM) y `230_certifex_solicitudes_diploma.sql` (la 199 de MultiCRM, mismo esquema): solicitudes, aviso de rechazo, lo revisado a mano antes de aprobar y el aviso «ha terminado la formación». Reaplicables.

**Orden de despliegue:** Certifex primero (contrato `/api/crm/v1` completo); luego el CRM en staging con la 230 y las cuatro variables apuntando a un Certifex de pruebas; Diego lo aprueba; y solo entonces producción con `VITE_CERTIFEX_PANEL=1`. El candado de un centro en Certifex (`npm run crm:clave`) va el último: desde ese momento ISEIE no emite nada sin el OK del CRM.

## Respuesta automática propia, en vez de Make (CRM#1714 · gemela CRM-ISEIE#1331)

Pantalla: **Email**, encima de las secuencias (permisos `automatizaciones.view` y `.edit`, de serie solo admin). Módulo `automatizaciones`, migración 417. Sin reglas, el CRM hace lo de siempre.

- **Qué hace:** cuando entra un prospecto por Make, por el webhook del campus, por un formulario o por un webhook con token, le contesta con una plantilla. Uno creado a mano no dispara nada.
- **Modos:** apagada (así nace), ensayo (apunta lo que haría, sin enviar) y encendida. «Probar» lo enseña con los últimos 20 prospectos, sin enviar ni apuntar.
- **Condiciones:** país de la web, origen, formación y gestora. Contesta una sola regla: la que tiene más condiciones y, a igualdad, la más antigua.
- **Para que no salgan dos:** encender pide confirmar que Make ya no contesta en ese campus; no se enciende si una secuencia contesta al momento; una vez por prospecto; y la misma persona por la misma formación, una vez cada 24 h.
- **Reintentos:** a 1, 5 y 15 minutos (`jobs/automatizacionesScheduler.js`; se apaga con `AUTOMATIZACIONES_DISABLED=1`). Si falla del todo, avisa en la campana a quien la encendió.
- **Límite:** se mira la regla 3 segundos después del alta. Si el servidor se reinicia justo ahí, ese prospecto se queda sin respuesta.

## Revisión diaria de los formularios de las webs

Para no perder ningún prospecto: cada día, desde las 7:00 de Madrid, el CRM mira si algo no ha entrado y manda **un correo solo si hay algo nuevo**. Módulo `revision-formularios`, `jobs/revisionFormulariosJob.js`, migración 418. Apagada de serie: se enciende en Módulos y tareas programadas (`REVISION_FORMULARIOS_ACTIVA`); los destinatarios, en Avisos del sistema (vacío: los super admin); lo demás, al pie de **Conexión › Webhooks › Prospectos** (permiso `forms.edit`).

- **Qué mira:** en cada webhook activo, envíos con error que no entraron después (ni en un reintento ni a mano); webhooks más de 24 h en modo escucha, y el envío que se quedó de muestra tras esa espera; altas del mismo correo en el mismo campus en 15 minutos; y el cruce con la web.
- **Lo que no se ha podido mirar también se avisa**, incluida una pasada anterior que no se completó. Un día sin envíos no es un fallo.
- **Sin repetir:** se guarda hasta dónde se avisó de cada cosa, y solo si el correo salió. Si no sale, se reintenta a la media hora. Errores y dobles se miran 7 días atrás.
- **No avisar de:** una página, un formulario de la web (por su nombre) o un webhook entero. En el formato avanzado de Elementor no llega la página: se excluye por el nombre del formulario. No afecta a los dobles.
- **Cruce con la web:** el CRM pregunta con una petición firmada (HMAC-SHA256, 5 minutos, un solo uso) y la web contesta el recuento y las huellas de los correos de las últimas 48 h, sin datos personales. El complemento de WordPress, con sus instrucciones, está en `docs/ejemplos/crm-revision-formularios.php`; **no está puesto en ninguna web**.
- **En el correo:** campus, desde cuándo y cuántas. Nunca datos de alumnos ni el texto del error.

## Asignación de leads por actividad (#284 · gemela de diego-landaeta/CRM#513, 27/10/2026)

Pedida por Carlos y definida con Diego. Pantalla: **Conexión › Asignación de leads** (super admin y admin; permisos `webhooks_salientes.*`). El paso a paso y su estado están en la issue diego-landaeta/CRM#513.

**Flujo.** Web (Brevo o SMTP de Hostinger) → **entrada de Make** (mailhook o webhook por campus) → `POST /api/asignacion/entrada` con la clave de la configuración (`Authorization: Bearer` o `X-API-Key`).
- **Hay alguna gestora activa:** el CRM crea el lead con ella (`idempotency_key = asignacion-<uid>`) y manda el formulario al **escenario 2**. Ese escenario no rota por HTTP ni crea el lead. Recibe los campos tal cual, más `gestora`, `responsable_*` y `lead_id`.
- **No hay ninguna, o la asignación está apagada:** el CRM no crea el lead y lo manda al **escenario 1**, el de siempre.
- **El CRM no contesta en 5 s o da error:** la entrada de Make lo manda al escenario 1 por su cuenta.
- **Envío a los escenarios:** lo hace el CRM, por mailhook (Brevo, cuenta `crm`) o webhook JSON. Reintenta a 1, 5 y 15 minutos (`jobs/asignacionScheduler.js`; se apaga con `ASIGNACION_DISABLED=1`).
- **Sin duplicados:** una decisión por campus y `uid`.

**Activa.** Al menos una acción en la ventana, que por defecto son 15 minutos y se configura entre 1 y 240. Todo está en `asignacion.actividad.js`.
- **Qué cuenta:**
  - `lead_interactions`: una nota cuenta solo si tiene 20 caracteres o más y no repite otra suya.
  - `lead_status_history`, sin los cambios deshechos en menos de 10 minutos.
  - `lead_reminders`, `lead_steps` y `lead_audit_log`.
  - WhatsApp salientes, también los mandados desde el móvil con el número conectado (instancia `crm-u<id>`). Se mira la hora de WhatsApp para que no cuente el historial; los grupos no cuentan.
  - `actividad_crm`, que apunta el middleware `registrarActividad` (crear lead, venta, cobro, matrícula, factura, proceso).
- **Candidatas:** las de `gestoresDelReparto` del campus. Con menos de dos, no se elige por actividad: va al escenario 1 (Diego, 28/10).
- **Freno de pruebas (temporal):** un formulario con correo @ejemplo.com se decide pero no crea lead ni se manda al escenario 1.
- **A quién le toca entre las activas:**
  1. menos asignados hoy en ese campus (día de Valencia; cada campus reparte aparte, Diego 28/10);
  2. menos en total en ese campus;
  3. la que lleva más rato sin recibir uno;
  4. el id.
- **«Hoy» suma también las conversaciones de WhatsApp que le abrió la persona ese día.** Si esa conversación acaba en un lead suyo, cuenta una sola vez.

**WhatsApp (widget).** `/api/w/data/:id.json` y `/api/w/whatsapp/:id.js` le dan a la web solo a la gestora del widget a la que le toca (`asignacion.widget.js`; la decisión se guarda 20 s por campus). La web ya elige al azar entre las que recibe, así que no hay que volver a pegar el código. Si no hay nadie activo, la web recibe todas las gestoras. Pulsar el botón no asigna nada.

**Tablas** (migraciones 243 y 244 aquí; 230 y 231 en el 360): `asignacion_destinos` (destinos cifrados y huella de la clave), `asignacion_decisiones` (qué se decidió, por qué y el envío) y `actividad_crm`.

**Probar en un staging:** `cd backend && node scripts/asignacion-e2e.mjs` en el servidor (se niega en las bases de producción). Crea una configuración contra un receptor de pruebas, simula actividad y borra todo al terminar. El 27/10 dio 31/31 en el staging de ISEIE y en /testeo.

## Versión 2.0.0 (en producción desde el 29/09/2026)

Lo nuevo está dentro del CRM en **Novedades** (`backend/src/modules/novedades/versiones.js`) y en la release `v2.0.0` de GitHub. En corto: el proceso comercial (cola por tramos, pasos en la ficha, seguimiento de fin de mes; desde el 29/09 un contacto solo cierra el paso que toca, en su día y uno por día — `shared/utils/pasoCerrado.js`), el feedback de quien no compra (correo, encuesta, panel y Reportes), las Novedades, los correos del equipo, mejoras de ventas y facturación, y la marca de ISEIE en correos y formularios.

---

# Índice de migraciones SQL — ISEIE

Fuente de verdad del esquema. Cada archivo en `backend/migrations/` es un SQL ejecutado, en orden.

| # | Archivo | Qué hace |
|---|---|---|
| 001 | 001_initial_schema.sql | CRM-ISEIE — Migración 001: Schema inicial consolidado |
| 002 | 002_products_conversions.sql | CRM-ISEIE — Migración 002: extras para products + conversions |
| 003 | 003_commissions.sql | CRM-ISEIE — Migración 003: Comisiones |
| 004 | 004_reincidente.sql | Migracion 004: Campo reincidente en leads |
| 005 | 005_expenses.sql | Migracion 005: Tabla expenses (egresos) |
| 006 | 006_custom_fields.sql | Migracion 006: Campos custom en leads |
| 007 | 007_api_credentials.sql | Migracion 007: Tabla api_credentials |
| 008 | 008_accounts_payable.sql | Migracion 008: Tabla accounts_payable (cuentas por pagar) |
| 009 | 009_product_categories.sql | Migracion 009: Categorias y subcategorias de productos |
| 018 | 018_lead_form_columns.sql | 018: Configuracion de campos base y columnas del listado de leads |
| 019 | 019_matriculas.sql | 019: Matriculas (post-conversion) |
| 020 | 020_email_sequences.sql | 020: Secuencias de email seguimiento (CRM-185) |
| 021 | 021_forms.sql | 021: Editor de forms (CRM-175) |
| 022 | 022_payroll.sql | 022: Nominas (CRM-171, CRM-173) |
| 023 | 023_woocommerce.sql | 023: WooCommerce import + mapeo (CRM-177) |
| 024 | 024_forms_webhook_matriculas_admision_wc_autosync.sql | 024: 3 mejoras |
| 025 | 025_webhook_listen_mode.sql | 025: Modo escucha tipo Make/Zapier para webhook tokens |
| 026 | 026_role_soporte.sql | 026: Rol "Desarrollador - Soporte" (rol generico que ve todos los proyectos) |
| 027 | 027_form_destination.sql | 027: Webhook destination + listen mode default |
| 029 | 029_documents.sql | 029: Módulo de documentos — facturas y certificados |
| 030 | 030_field_definitions_multi_entity.sql | Migracion 030: Campos custom multi-entidad (lead, client, product) |
| 030 | 030_installation_bundles.sql | 030: Bundles de instalacion (CRM-302). Singleton id=1. |
| 031 | 031_performance_indexes.sql | Migración 031: índices FK faltantes + columna notificado_at en lead_reminders |
| 032 | 032_project_channels.sql | Migración 032: canales embebidos por proyecto (CRM-208 / CRM-211) |
| 033 | 033_roles_permissions.sql | Migración 033: Custom roles + overrides de permisos (idempotente). |
| 037 | 037_status.sql | Migración 037: Página de status del sistema. Owner crm_iseie_user. |
| 038 | 038_lead_emails_and_shortcuts.sql | Migración 038: lead_emails (CRM-231) + projects.shortcuts (CRM-235) |
| 039 | 039_categories_tree.sql | Migración 039 (categories): árbol N niveles para product_categories |
| 039 | 039_document_audit_log.sql | 039 (audit): Audit log de documentos (factura/certificado) |
| 040 | 040_documents_r2_and_email.sql | 040 (documents R2 + email): r2_key en documents + auto_email_documents en projects |
| 040 | 040_role_views.sql | Migración 040 (role_views): vista por defecto de roles custom |
| 042 | 042_email_templates.sql | 042_email_templates.sql |
| 043 | 043_external_panels.sql | Migración 043: paneles externos por proyecto (CRM-155) |
| 045 | 045_product_modules.sql | Migración 045 (product_modules): módulos/temario de productos. |
| 046 | 046_project_connectors.sql | Migración 046: Conectores configurables por proyecto. |
| 047 | 047_webhook_subtype.sql | Migración 047: distinguir webhook JSON vs mailhook (email entrante) |
| 048 | 048_wc_field_mapping.sql | Migración 048: mapping configurable para WC import |
| 049 | 049_webhook_default_product.sql | Migración 049: producto por defecto + matching por URL en webhooks |
| 050 | 050_form_template_events.sql | Migración 050: historial de eventos recibidos por webhook/mailhook/form |
| 051 | 051_wc_default_currency.sql | Migración 051: divisa por defecto del WC import |
| 052 | 052_wp_acf_importer.sql | Migración 052: importer multi-fuente WP REST + ACF |
| 053 | 053_unify_sections_as_text.sql | Migración 053: simplificar — secciones como TEXT unificado |
| 056 | 056_add_whatsapp_canal.sql | Migración 056: añadir 'whatsapp' al enum utm_channel |
| 058 | 058_leads_soft_delete.sql | Migración 058: soft delete de leads + auditoría |
| 059 | 059_leads_propuesto.sql | Migración 059: flag "propuesto" (cross-sell) |
| 061 | 061_lead_spam_reports.sql | Migración 061: reportes de spam |
| 063 | 063_make_webhooks.sql | Migración 063: Make.com webhooks por proyecto |
| 064 | 064_wp_pages_strategy.sql | Permite source_strategy='wp_pages' para sitios sin WC ni CPTs, |
| 065 | 065_products_brochure_url.sql | Añade brochure_url para almacenar PDF/folleto del curso extraído por scraper. |
| 066 | 066_normalize_phones.sql | Normaliza todos los teléfonos al formato E.164 con +. |
| 067 | 067_products_list_index.sql | Índice para acelerar el listado de productos del catálogo. |
| 068 | 068_sales_goals.sql | Metas de venta por gestor + periodo (mensual). |
| 069 | 069_admin_notifications.sql | Notificaciones para admin/superadmin (eventos que necesitan visibilidad operativa). |
| 070 | 070_sales_goal_history.sql | Historial de cambios en metas de venta. Snapshot del estado anterior cada |
| 071 | 071_meta_ads.sql | Integración Meta Marketing API (extracción de métricas, solo lectura). |
| 072 | 072_lead_audit_log.sql | Audit log de cambios en la ficha de un lead. |
| 072 | 072_meta_adsets_ads.sql | Etapa 3: AdSets y Ads. Misma forma que campaigns (snapshot + daily). |
| 073 | 073_dup_review_queue.sql | Cola de revisión de duplicados. |
| 073 | 073_meta_multi_account.sql | Multi-cuenta: un proyecto puede tener N cuentas publicitarias Meta. |
| 074 | 074_lead_products.sql | Multi-cursos por lead (#18). |
| 074 | 074_meta_adset_products.sql | Asociar productos a AdSets (no solo a campañas). Cada adset suele corresponder |
| 075 | 075_default_por_contactar.sql | Default del estado de un lead nuevo cambia de 'nuevo' → 'por_contactar'. |
| 076 | 076_change_requests.sql | Módulo RFC (Request For Change): solicitud de cambio + aprobaciones CCB + adjuntos. |
| 077 | 077_rfc_project_optional.sql | RFC sin proyecto = "General" (cambios cross-proyecto o de plataforma). |
| 078 | 078_user_projects_recibe_leads.sql | Opt-in per-project para que admins reciban leads del round-robin. |
| 079 | 079_admin_notifs_target_users.sql | Notificaciones dirigidas a usuarios concretos (no solo broadcast a admins). |
| 080 | 080_backfill_conversion_producto_id.sql | Backfill: rellenar conversions.producto_contratado_id matching por nombre. |
| 081 | 081_epic_b_expenses_extensions.sql | EPIC B — Egresos / Gastos |
| 082 | 082_leads_identificacion_fiscal.sql | 082 — Campo opcional de identificación fiscal en leads (para facturas). |
| 083 | 083_leads_direccion_fiscal.sql | 083 — Campo opcional de dirección fiscal en leads (para facturas). |
| 084 | 084_project_integrations.sql | 084 — project_integrations: credenciales por proyecto para Stripe / Brevo. |
| 085 | 085_lead_status_proxima_convocatoria.sql | 085 — Añade el valor 'proxima_convocatoria' al enum lead_status. |
| 086 | 086_stripe_payments.sql | Migracion 088: stripe_payments |
| 087 | 087_stripe_disputes_extra.sql | Campos extra para gestion de disputas: |
| 088 | 088_invoices.sql | Migracion 090: Facturacion (modelo aprobado 2026-06-17) |
| 089 | 089_invoices_extras.sql | Migracion 091: metodo_pago, pie_pago, y reset de secuencia por admin |
| 090 | 090_conversion_items_iva.sql | Migracion 092: multi-item en conversiones + IVA configurable |
| 091 | 091_whatsapp_widget.sql | Migracion 093: Widget WhatsApp rotativo por proyecto |
| 092 | 092_invoices_rectificativa.sql | Migracion 094: Facturas rectificativas (de abono) |
| 093 | 093_descuentos.sql | Migracion 095: Descuentos por cuadros en conversiones y facturas |
| 094 | 094_invoice_issuers.sql | Migracion 096: Multi-emisor de facturas |
| 095 | 095_issuer_logo_key.sql | issuer_logo_key |
| 096 | 096_invoice_templates.sql | Plantillas visuales de factura (editor tipo Canva). Cada plantilla guarda un |
| 097 | 097_issuer_serie.sql | issuer_serie |
| 098 | 098_template_condicion.sql | template_condicion |
| 099 | 099_fiscal_regimenes.sql | Migración 101: Regímenes fiscales + coletillas parametrizadas (editables desde el panel) |
| 100 | 100_sociedades.sql | Migración 102: Sociedades emisoras (agrupación de proyectos) + asignación proyecto→sociedad |
| 101 | 101_facturacion_cimientos.sql | Cimientos de datos del módulo de facturación (spec v1.0, paso 1) |
| 102 | 102_numeracion_por_sociedad.sql | Numeración por sociedad (spec REQ-NUM-01/02): el contador de facturas es por |
| 103 | 103_proformas.sql | Migración 103: Proformas / presupuestos |
| 104 | 104_invoices_borrador.sql | Migracion 104: Facturas en BORRADOR (preliminares) |
| 107 | 107_invoice_per_payment.sql | 107_invoice_per_payment.sql |
| 108 | 108_installment_concepto.sql | Concepto editable por cuota (mensualidades/fraccionados): predefinidos + otros |
| 109 | 109_factura_manager.sql | Permiso factura_manager: gestora que puede gestionar (editar, corregir, abonar, |
| 110 | 110_editar_fechas_factura.sql | Permiso acotado: usuario que SOLO puede cambiar las fechas (emisión y pago) de |
| 111 | 111_conversion_vendedora.sql | Vendedora POR VENTA. El responsable del lead (leads.responsable_id) es quien |
| 112 | 112_factura_equivalente_eur.sql | Doble moneda MANUAL en facturas y pagos |
| 113 | 113_stripe_fee_neto.sql | Comisión y neto liquidado por Stripe en cada cobro |
| 114 | 114_expenses_extensions.sql | Egresos: categorías auto-generadas + comprobante + origen automático |
| 115 | 115_facturacion_al_dia.sql | Corte de facturacion: hasta que dia esta la facturacion puesta al dia |
| 116 | 116_stripe_revisado_y_proforma_aprobacion.sql | 1) Hasta que fecha estan ya revisados los cobros de Stripe |
| 117 | 117_conversion_es_mensualidad.sql | Marcar una venta como "esto en realidad es una mensualidad" |
| 118 | 118_payment_method_valores_que_faltaban.sql | 118 · El enum payment_method se habia quedado corto |
| 119 | 119_invoices_cliente_tipo.sql | 119 · La factura necesita saber si el cliente es empresa o persona |
| 120 | 120_invoice_issuers_alias.sql | Un nombre corto para distinguir emisoras que comparten datos fiscales |
| 121 | 121_conversion_payments_metodo.sql | Migracion 121: conversion_payments.metodo |
| 122 | 122_whatsapp_templates.sql | Migracion 122: plantillas de WhatsApp en base de datos |
| 123 | 123_tutores_rol.sql | Tutores · el rol nuevo |
| 124 | 124_tutores.sql | Tutores y colaboraciones · las tablas |
| 125 | 125_reembolsos_y_comisiones.sql | Reembolsos: de que pago son, y que pasa con la comision del tutor |
| 126 | 126_gestor_colaboraciones.sql | Permiso gestor_colaboraciones: quien da de alta tutores y les asigna cursos, |
| 127 | 127_registro_de_correos.sql | Migracion 127: registro de correos enviados |
| 128 | 128_whatsapp_conversaciones.sql | Migracion 128: conversaciones y mensajes de WhatsApp |
| 129 | 129_whatsapp_consentimiento.sql | Quien acepto enlazar un numero, y cuando |
| 130 | 130_whatsapp_responde_a.sql | A que mensaje responde cada mensaje |
| 131 | 131_lead_whatsapp_usuario.sql | El usuario de WhatsApp de un prospecto, además de su teléfono |
| 132 | 132_avisos_por_correo.sql | Migracion 132: que cada persona pueda apagar sus avisos por correo |
| 133 | 133_tutor_banco.sql | Migracion 133: el banco del tutor |
| 134 | 134_whatsapp_participante.sql | Quien escribio cada mensaje de un grupo |
| 135 | 135_wa_mensajes_unico_por_conversacion.sql | El identificador de WhatsApp es unico POR CONVERSACION, no en toda la tabla |
| 136 | 136_numero_de_factura_unico_por_serie.sql | El numero de factura, unico por SERIE y AÑO. No por proyecto |
| 142 | 142_plazas_y_cierre.sql | #86 · Plazas y cierre de convocatoria en el catalogo. |
| 143 | 143_pasos_comerciales.sql | #87 · Los cinco pasos del proceso comercial, en la base y editables. |
| 146 | 146_agenda_del_lead.sql | La agenda de cada prospecto: qué paso del proceso le toca y qué día. |
| 147 | 147_convocatorias.sql | Las convocatorias, y a quién se le ofrecieron (#86). |
| 148 | 148_proyecto_de_pruebas.sql | Un proyecto marcado como DE PRUEBAS, para trastear en producción sin |
| 149 | 149_busqueda_de_tutor.sql | Si se está buscando tutor para una formación, y con qué anuncio. |
| 150 | 150_ventas_compartidas.sql | Una venta, dos gestoras: repartir el mérito sin descuadrar los totales. |
| 156 | 156_estados_comision_tutor.sql | Los estados de la comision del tutor: dos mas. |
| 157 | 157_entregables_del_tutor.sql | Que ha entregado cada tutor de cada formacion. |
| 159 | 159_usa_whatsapp.sql | Portada desde MultiCRM el 16/09/2026. Alli es la 167; aqui la serie va |
| 160 | 160_etiquetas_de_whatsapp.sql | Portada desde MultiCRM el 16/09/2026. Alli es la 168; aqui la serie va |
| 161 | 161_etiquetas_pendientes.sql | Portada desde MultiCRM el 16/09/2026. Alli es la 169; aqui la serie va |
| 162 | 162_lid_de_la_conversacion.sql | Portada desde MultiCRM el 16/09/2026. Alli es la 170; aqui la serie va |
| 163 | 163_hora_de_sincronizacion.sql | La hora a la que sincroniza cada proyecto su catalogo. |
| 164 | 164_plantilla_por_paso.sql | Cada plantilla, atada a su paso del proceso comercial. |
| 165 | 165_correo_por_paso.sql | El correo de cada paso, atado al paso (la otra mitad del #88). |
| 166 | 166_roles_adicionales.sql | Un usuario puede tener MAS DE UN ROL. |
| 167 | 167_feedback.sql | El correo de «¿por qué has desistido?» y lo que contesta cada uno |
| 168 | 168_remitente_no_contestar.sql | El remitente «no contestar» de cada campus |
| 169 | 169_feedback_respuestas.sql | La encuesta de feedback, con todas sus preguntas |
| 170 | 170_cabecera_de_marca.sql | El fondo de la cabecera de cada marca, en correos y formularios |
| 171 | 171_novedades.sql | Las novedades de cada versión: cuándo y a quién se mandaron |

> **Comprobado el 29/09/2026 contra el catálogo de producción** (no contra la
> salida de ningún comando): aplicadas todas las de esta lista hasta la **171**.
> Las de la 2.0.0 se aplicaron ese día (167–171).


> **Estado al 04/09/2026**, comprobado contra el catalogo de Postgres y no
> contra la salida de ningun comando. Aplicadas **hasta la 136**, incluida la
> del numero de factura unico por serie. La **132** no esta aplicada.
>
> De la 137 en adelante no existen aqui todavia: son del panel de claves (#80),
> las columnas por entidad (#8) y los tipos de proyecto (#15), y ese trabajo
> esta hecho en MultiCRM y falta portarlo. La paridad se cumple cuando llegue.
>
> Y ojo con el **#71**: el usuario del CRM no es dueño de varias tablas, asi que
> `ALTER TABLE` falla con «must be owner of». Esas hay que pasarlas como
> `postgres`.

---

# Módulo de Facturación — MultiCRM (documento completo)

> **Estado:** documento vivo de diseño e implementación.
> **Base:** *Especificación Funcional — Módulo de Facturación MultiCRM v1.0* (Manuel Casas, 2026-07-02).
> **Alcance:** aplica a **ambos CRMs** (ISEIH `360crm.tech/crm` e ISEIE `crm.iseie.com`), que comparten el mismo código de facturación (paridad).
> **Autores implementación:** Diego (backend) · Ángel (frontend).

Este documento consolida el spec funcional con **lo que ya está construido**, el **análisis de brechas por REQ**, la **arquitectura de datos**, el **plan para conectar proyectos ↔ sociedades** y el **roadmap por fases**. Convención: ✅ hecho · 🟡 parcial · ⛔ pendiente.

---

## 1. Resumen ejecutivo

El módulo `invoices` ya cubre buena parte del **motor común** del spec (numeración por serie, PDF configurable, rectificativas, snapshot fiscal, IVA/descuentos, plantillas condicionales). Lo que falta es sobre todo **el motor fiscal por producto/cliente**, **las proformas**, la **numeración a nivel de sociedad** (hoy es por proyecto), la **auto-facturación de todo pago**, el **panel por sociedad + ALL**, y los campos de **moneda/tipo de cambio** y **reserva Verifactu**.

| Área | Estado | Nota |
|---|---|---|
| Multi-emisor (sociedades emisoras) | ✅ | `invoice_issuers` con NIF, domicilio, IBAN, logo, serie propia |
| Serie correlativa | 🟡 | Existe, pero **keyed por proyecto**, no por sociedad (ver §4) |
| Tipos: factura / rectificativa | ✅ | `tipo` = normal/rectificativa, abono con importes negativos y serie `R+serie` |
| Tipos: proforma | ⛔ | No implementado |
| PDF configurable (editor Canva) | ✅ | Bloques A4 drag&drop, plantillas por empresa, encabezados editables |
| Plantillas condicionales por país | ✅ | España / extranjero / todos — selección automática |
| Motor fiscal (IVA por producto + cliente) | 🟡 | Sólo IVA 21/incluido/exento + condición país. Falta régimen por producto y reglas UE/Canarias |
| Coletillas parametrizadas | 🟡 | `leyenda_iva` libre por factura; falta tabla de regímenes→coletilla editable |
| Auto-factura al detectar/registrar pago | 🟡 | Modal manual + sync Stripe; falta asignación automática de nº en TODO pago |
| Panel por sociedad + ALL + export | 🟡 | Panel por proyecto con filtros; falta consolidado por sociedad y export Excel |
| Reembolsos → rectificativa automática | 🟡 | Rectificativa manual; falta disparo automático desde refund de Stripe |
| Moneda + tipo de cambio (LATAM) | ⛔ | No implementado |
| Conservación de PDF | ✅ | PDF guardado en disco por proyecto/año |
| Reserva Verifactu (`hash_encadenado`, `qr`) | ⛔ | Campos aún no creados |

---

## 2. Arquitectura de dos capas (spec §2) — mapeo al código actual

| Capa del spec | Dónde vive hoy |
|---|---|
| **A. Motor común** (numeración, tipos, IVA, PDF, coletillas, rectificativas, panel) | `backend/src/modules/invoices/*` (`invoices.model.js`, `invoices.service.js`, `invoices.controller.js`, `invoices.routes.js`) + `frontend/src/modules/invoices/*` |
| **B. Configuración por sociedad/proyecto** (datos fiscales, series, régimen fiscal por producto) | `invoice_issuers` (sociedades) · `invoice_sequences` (series) · `invoice_templates` (diseño) · **falta** `regimenes_fiscales` y `productos.regimen_fiscal_id` |

**Principio:** dar de alta un proyecto nuevo debe ser **sólo configuración** (REQ-PROY-01). Hoy se cumple para emisor/serie/plantilla; falta el régimen fiscal por producto.

---

## 3. Sociedades emisoras y conexión de proyectos (spec §3)

Tres sociedades = tres NIF = tres series independientes. Los proyectos se reparten **entre los dos CRMs**, por eso las sociedades son un concepto **transversal** (una misma SL emite en ambos CRMs).

| Sociedad emisora (NIF) | Proyectos | CRM donde vive el proyecto |
|---|---|---|
| **Lateral Thinking Solutions SL** | Academia IA | (a confirmar) |
| **Ictess Ingeniería e Innovación SL** | ICTESS · Veterinary AI | ISEIE |
| **CEDIA Investigación y Desarrollo SL** | Fono Aprende · Psiko Aprende · ISEIH · ISAEG · Psicólogo IA · Nutricionista IA · Tarot IA · Sexólogo IA | ISEIH (+ los IA) |

### Plan de conexión (a ejecutar)
1. **Dar de alta las 3 sociedades** como `invoice_issuers` en cada CRM donde tengan proyectos (datos fiscales reales + serie + logo). *Hecho parcial: la UI de empresas emisoras ya existe.*
2. **Asignar cada proyecto a su sociedad por defecto**: nuevo campo `projects.sociedad_emisora_id` (→ `invoice_issuers.id`) para que al facturar un proyecto se **preseleccione** su sociedad sin elegir a mano. (REQ-PROY-01)
3. **Unificar la serie a nivel sociedad** (ver §4) para que todos los proyectos de CEDIA compartan el correlativo `CEDIA-2026-NNNN`.

> ⚠️ **Decisión pendiente de Manuel:** ¿la sociedad se asigna por proyecto (fija) o se puede elegir por factura? Recomendación: **por proyecto** (default) con opción de cambiar por factura para casos excepcionales.

---

## 4. Numeración y series (spec §4) — **brecha principal**

**Estado hoy:** `invoice_sequences` tiene clave primaria **`(project_id, año, serie)`**. La serie vive en `invoice_issuers.serie` y al emitir se usa esa serie, pero el **contador es por proyecto**.

**Problema:** si CEDIA emite para 8 proyectos con serie `CEDIA`, hoy habría **8 contadores** distintos con la misma serie → números repetidos o incoherentes entre proyectos. El spec exige **una única serie correlativa por sociedad** (REQ-NUM-01/02).

**Solución propuesta:**
- Cambiar la clave de secuencia a **`(sociedad/serie, año)`** en vez de por proyecto. Concretamente: nueva tabla `invoice_series` `(id, issuer_id, tipo, prefijo, año, contador_actual)` o migrar `invoice_sequences` a keyear por `issuer_id + serie + año`.
- El nº se asigna **atómicamente** dentro de la transacción de creación (ya se hace vía `nextNumero()` con `SELECT … FOR UPDATE`/UPSERT), sólo cambia la clave.

| REQ | Estado | Detalle |
|---|---|---|
| REQ-NUM-01 serie por sociedad | 🟡→⛔ | Hoy por proyecto. **Migrar a por sociedad.** |
| REQ-NUM-02 sin huecos, no reutilizable | ✅ | El nº se asigna y no se borra; anular ≠ borrar (ver §9) |
| REQ-NUM-03 cierre 31/dic, reinicio 01/ene | ✅ | La secuencia incluye `año`; el contador reinicia por año |
| REQ-NUM-04 formato `[SERIE]-[AÑO]-[NNNN]` | 🟡 | Hoy `AÑO/NNNN`. **Cambiar a `SERIE-AÑO-NNNN`** (p. ej. `CEDIA-2026-0001`) — confirmar con Manuel |
| REQ-NUM-05 series propias proforma/rectificativa | 🟡 | Rectificativa ya usa `R+serie`. **Falta proforma** (`PRO-…`) |

---

## 5. Tipos de documento (spec §5)

| Tipo | Estado | Implementación |
|---|---|---|
| **Factura** | ✅ | `invoices.tipo='normal'`, correlativa, se genera al registrar/detectar pago o manualmente |
| **Rectificativa** | ✅ | `tipo='rectificativa'`, serie `R+serie`, `rectifica_id`/`rectifica_codigo` (referencia obligatoria), importes negativos |
| **Proforma** | ⛔ | **Pendiente.** Nuevo `tipo='proforma'`, serie `PRO-…`, **sin consumir** el correlativo de facturas; al confirmarse el pago se genera la factura real |

**REQ-DOC-01 (regla clave):** *todo pago genera número de factura automáticamente*. 🟡 Hoy la emisión es manual o vía modal al registrar pago; falta que **todo** pago detectado/registrado asigne número aunque no se pida el PDF.

---

## 6. Registro y detección de pagos (spec §6)

| REQ | Estado | Detalle |
|---|---|---|
| REQ-PAG-01 Stripe automático | 🟡 | Ya hay sync de `stripe_payments` (cron 5 min) + asociación a conversiones. **Falta** el paso "cobro confirmado → crea factura con nº". |
| REQ-PAG-02 transferencia manual | 🟡 | Se registra pago en la conversión; hay modal "generar factura". **Falta** asignación automática de nº igual que Stripe. |
| REQ-PAG-03 proforma bajo petición | ⛔ | Depende de implementar proformas (§5). |

**Acción:** un servicio `emitInvoiceForPayment(pago)` común que, ante cualquier pago (Stripe o transferencia), resuelva sociedad → serie → nº → régimen fiscal → coletilla → crea `invoice` (+ PDF opcional). Es el corazón de REQ-DOC-01/PAG-01/02.

---

## 7. Motor fiscal — IVA y coletillas (spec §7) — **el núcleo pendiente**

Hoy el IVA es una decisión simple en el formulario (21% / incluido / exento) + plantilla por país. El spec pide un **motor** que combine **régimen del producto** × **ubicación/tipo de cliente**.

### 7.1 Régimen por producto (REQ-FIS-01) — ⛔
- Nueva tabla **`regimenes_fiscales`** `(id, nombre, aplica_iva bool, tipo_iva, coletilla)`.
- Nuevo campo **`products.regimen_fiscal_id`** (herramientas digitales → 21%; formación exenta → sin IVA).

### 7.2 Reglas por ubicación/cliente (REQ-FIS-02) — ⛔
Motor que resuelve el IVA final combinando régimen + origen del pago:

| Origen | IVA | Regla |
|---|---|---|
| España — con IVA | 21% incluido | producto no exento |
| España — exento | 0% | producto/formación exenta |
| Canarias | 0% (IGIC) | asimilada a exportación |
| UE B2B (VIES válido) | 0% | inversión del sujeto pasivo — requiere `nif_iva_vies` |
| UE B2C | según normativa | servicios digitales (a confirmar asesoría) |
| Fuera UE | 0% | no sujeta / exportación de servicios |

Requiere en el cliente: `pais`, `tipo (particular/empresa)`, `nif_iva_vies`. Los leads ya tienen país y NIF fiscal; **falta** `tipo` y `nif_iva_vies` + (opcional) validación VIES.

### 7.3 Coletillas automáticas (REQ-FIS-03) — 🟡
- Hoy `invoices.leyenda_iva` es texto libre por factura (se imprime en el PDF).
- **Falta** que la coletilla salga **de la tabla `regimenes_fiscales`** (editable, no hardcodeada) según el caso resuelto por el motor. Textos borrador en el spec §7.3 — **a validar con asesoría**.

---

## 8. Datos obligatorios (spec §8)

Capturados hoy en `invoices`: serie/nº, `fecha_emision`, emisor completo (snapshot `issuer_*`), descripción (items), cliente (nombre/nif/dirección/país/…), `base_imponible`, `iva_pct`/`iva_importe`, `total`, `leyenda_iva`. 

**Falta:** `fecha_operacion` (devengo, distinta de expedición) y `cliente.nif_iva_vies`. ✅ el resto está.

---

## 9. Panel de facturas (spec §9)

- ✅ Panel por proyecto (`InvoicesPage`) con lista, KPIs (facturado/cobrado/IVA), filtros (estado, fechas, búsqueda) y "Ventas sin factura".
- 🟡 **REQ-PAN-01/03:** falta la vista **por sociedad** y la **global "ALL"** consolidando las tres SL (columnas: Nº, Fecha, Cliente, Proyecto, Servicio, Base, IVA, Total, Estado).
- 🟡 **Estados:** hoy `emitida/enviada/pagada/cancelada`; el spec pide `pagada/rectificada/anulada/proforma`. **Alinear** el enum.
- ⛔ **REQ-PAN-04:** export a Excel/PDF para la asesoría.

---

## 10. Reembolsos, anulaciones, moneda, conservación (spec §10-11)

| REQ | Estado | Detalle |
|---|---|---|
| REQ-REE-01 refund Stripe → rectificativa | 🟡 | Rectificativa manual lista; **falta** disparo automático desde `charge.refunded` |
| REQ-REE-02 anulación sin borrar | ✅ | Cancelar marca estado, no borra nº (falta renombrar a "anulada") |
| REQ-MON-01 moneda + tipo de cambio | ⛔ | **Nuevos campos** `moneda`, `tipo_cambio`, importe en EUR para cobros LATAM (MXN/CLP/PEN) |
| REQ-CON-01 conservación PDF | ✅ | PDF persistido por proyecto/año; añadir política de retención 4/6 años |

---

## 11. Modelo de datos — actual vs objetivo

| Tabla spec | Tabla actual | Acción |
|---|---|---|
| `sociedades` | `invoice_issuers` | ✅ (renombra conceptualmente). Añadir link desde `projects` |
| `proyectos` | `projects` | ➕ `sociedad_emisora_id` |
| `series` | `invoice_sequences` | 🔧 **re-key por sociedad** + `tipo` (factura/proforma/rectificativa) |
| `regimenes_fiscales` | — | ➕ **crear** `(nombre, aplica_iva, tipo_iva, coletilla)` |
| `productos` | `products` | ➕ `regimen_fiscal_id` |
| `clientes` | `leads` | ➕ `tipo (particular/empresa)`, `nif_iva_vies` (país/NIF ya existen) |
| `facturas` | `invoices` (55 cols) | ➕ `fecha_operacion`, `moneda`, `tipo_cambio`, `pago_id`, `hash_encadenado`, `qr`; alinear `estado`; añadir `proforma` |
| `pagos` | `stripe_payments` + `conversion_payments` | 🔧 unificar concepto `pago(origen, importe, moneda, fecha, ref_externa)` |

`invoices` **ya incluye** el snapshot del emisor, `tipo`, `rectifica_id`, descuentos y `template_id` — buena base para no reconstruir nada.

---

## 12. Análisis de brechas por REQ

| REQ | Estado | Trabajo pendiente |
|---|---|---|
| REQ-PROY-01 | 🟡 | `projects.sociedad_emisora_id` + preselección |
| REQ-NUM-01 | ⛔ | Serie por **sociedad** (hoy por proyecto) |
| REQ-NUM-02 | ✅ | — |
| REQ-NUM-03 | ✅ | — |
| REQ-NUM-04 | 🟡 | Formato `SERIE-AÑO-NNNN` (confirmar) |
| REQ-NUM-05 | 🟡 | Serie de **proforma** |
| REQ-DOC-01 | 🟡 | Auto-nº en todo pago |
| REQ-PAG-01/02 | 🟡 | Servicio común `emitInvoiceForPayment` |
| REQ-PAG-03 | ⛔ | Proformas |
| REQ-FIS-01 | ⛔ | `regimenes_fiscales` + `products.regimen_fiscal_id` |
| REQ-FIS-02 | ⛔ | Motor de reglas ubicación/cliente (Canarias, UE B2B/B2C, fuera UE) |
| REQ-FIS-03 | 🟡 | Coletilla desde tabla editable |
| REQ-DAT-01 | 🟡 | `fecha_operacion`, `nif_iva_vies` |
| REQ-PAN-01/02 | ✅/🟡 | Panel por sociedad |
| REQ-PAN-03 | ⛔ | Vista ALL consolidada |
| REQ-PAN-04 | ⛔ | Export Excel/PDF |
| REQ-REE-01 | 🟡 | Refund Stripe → rectificativa auto |
| REQ-REE-02 | ✅ | Renombrar estado "anulada" |
| REQ-MON-01 | ⛔ | Moneda + tipo de cambio |
| REQ-CON-01 | ✅ | Política de retención |
| Verifactu-ready | ⛔ | Columnas `hash_encadenado`, `qr` (vacías) |

---

## 13. Roadmap propuesto (por fases)

- **Fase A — Sociedades y numeración correcta** *(base fiscal)*
  Alta de las 3 SL, `projects.sociedad_emisora_id`, re-key de series **por sociedad**, formato `SERIE-AÑO-NNNN`, estados alineados, columnas Verifactu-ready.
- **Fase B — Motor fiscal**
  `regimenes_fiscales` + `products.regimen_fiscal_id` + motor de reglas (España/Canarias/UE B2B-B2C/fuera UE) + coletillas parametrizadas + `nif_iva_vies` y `tipo` de cliente.
- **Fase C — Auto-facturación de pagos**
  `emitInvoiceForPayment` común (Stripe + transferencia), auto-nº en todo pago (REQ-DOC-01), refund Stripe → rectificativa (REQ-REE-01).
- **Fase D — Proformas** (serie propia, conversión a factura al pagar).
- **Fase E — Panel por sociedad + ALL + export** (Excel/PDF) y estados `pagada/rectificada/anulada/proforma`.
- **Fase F — Moneda/tipo de cambio** (cobros LATAM en EUR + tasa de la fecha de devengo).
- **(Futuro) Verifactu / Ley Antifraude** — sólo cuando se active; la base ya queda preparada.

Lo **ya construido** (multi-emisor, editor Canva, plantillas condicionales, rectificativas, snapshot fiscal, IVA/descuentos, unificación de facturación, numeración por empresa) es la base sobre la que se montan estas fases — **no hay que reconstruir**, sólo extender.

---

## 13.bis Decisiones confirmadas (2026-07-02)

- **Sociedades:** se crean desde **Empresas emisoras** (ya existe). La **serie la escribe/edita el admin o superadmin** (ya editable). Datos fiscales reales los carga el equipo.
- **Formato de numeración:** **configurable por el superadmin** (no fijo en código). El formato exacto (`SERIE-AÑO-NNNN` vs `AÑO/NNNN`) se decide al revisar las facturas reales.
- **Auto-facturación de pagos (prioridad):** un cobro de **Stripe** genera factura + correlativo automáticamente; un pago por **transferencia**, al registrarse, también recibe su correlativo. (REQ-PAG-01/02, Fase C).
- **Resumen descargable por mes/período** + **conteo de IVA aproximado** en el panel (Fase E). *IVA aprox. ya visible en la pantalla de Ventas.*
- **Comisiones (nuevo módulo):** modelo **mixto** — cada persona puede tener **salario fijo** y/o **comisión** (por **venta individual** con % propio, o por **equipo** según su participación). Se **suman**. (Fase H).
- **Ventas (simplificar):** mostrar nº de conversiones (hecho) + **eliminar conversión** (con salvaguardas: no borrar si tiene factura/pagos asociados).
- **"Cuadro de períodos al pagar":** en pausa hasta que Manuel lo aclare.

### 13.ter Requisitos nuevos (2026-07-02, 2ª tanda)

- **REQ-GATE-01 — Bloqueo de emisión sin datos fiscales:** el CRM **no debe permitir crear/emitir facturas** hasta que la **sociedad emisora** tenga sus datos fiscales completos. Aviso claro + enlace al panel. El bloqueo aplica **sólo a la emisión de facturas**; el resto del CRM sigue funcionando (leads, ventas, etc.) — *no rompe el flujo actual*.
- **REQ-GATE-02 — Validación exacta para España:** los datos fiscales del emisor deben validarse **para España**: razón social, **NIF/CIF válido** (DNI/NIE/CIF con dígito de control), dirección, ciudad, código postal y país. Sólo con todo correcto se habilita facturar.
- **REQ-PANEL-01 — Panel de sociedades:** un panel (dentro de *Configuración de facturación → Empresas emisoras*) donde el admin/superadmin **completa y ve el estado** de cada sociedad (✓ completa / ⚠ faltan campos), y desde donde se resuelve el bloqueo.
- **REQ-VISTA-01 — Vistas por sociedad:** las **vistas de proyectos se organizan por sociedad**. Cada proyecto pertenece a una sociedad (`projects.sociedad_emisora_id`) y el panel de facturación puede verse **por sociedad** y en **"ALL"** (consolidado). Depende de Fase A.
- **Mapeo confirmado:** **Academia IA → Lateral Thinking Solutions SL.**

## 15. Cómo trabajaremos en ambos CRMs (método de trabajo)

El módulo de facturación es **idéntico** en los dos CRMs (regla de **paridad absoluta**): ISEIH (`360crm.tech/crm`) e ISEIE (`crm.iseie.com`) comparten el mismo código de `invoices` y del motor fiscal. Toda mejora se hace **en los dos**.

**Reglas de trabajo:**
1. **Paridad de código:** los archivos del módulo `invoices` (backend `backend/src/modules/invoices/*` y frontend `frontend/src/modules/invoices/*`) se mantienen espejo entre ambos repos. Se editan en uno y se replican al otro. **Excepción:** archivos de navegación/rutas (Sidebar, App.jsx) y de branding **NO** se copian enteros — se hacen ediciones puntuales, porque difieren (ISEIE usa base `/accounting`, ISEIH `/finanzas`; sidebars distintos).
2. **Migraciones de DB:** cada cambio de esquema se aplica a **ambas** bases (`crm_prod_db` en ISEIH · `crm_iseie` en ISEIE). Numeración de migraciones independiente por repo.
3. **Sociedades transversales:** una misma sociedad (ej. **CEDIA**) emite en **ambos CRMs**, porque sus proyectos viven repartidos. Las sociedades se dan de alta como *empresas emisoras* en **cada CRM donde tenga proyectos**. Si más adelante se centraliza, se evaluará una tabla compartida.
4. **Reparto de proyectos → sociedad → CRM:**

   | Sociedad | Proyectos | CRM |
   |---|---|---|
   | Lateral Thinking Solutions SL | Academia IA | (confirmar) |
   | Ictess Ingeniería e Innovación SL | ICTESS · Veterinary AI | ISEIE |
   | CEDIA Investigación y Desarrollo SL | Fono Aprende · Psiko Aprende · ISEIH · ISAEG · Psicólogo IA · Nutricionista IA · Tarot IA · Sexólogo IA | ISEIH (+ IA) |

5. **Deploy:** cada cambio → build + deploy en los dos servidores (VPS ISEIH `187.124.128.126` vía SSH · VPS ISEIE `72.60.90.135` vía paramiko) + commit/push a `main` en ambos repos.
6. **Orden de fases (aplican a ambos):** A (sociedades + numeración + **gating fiscal**) → C (auto-factura pagos) → E (resumen/export) → H (comisiones) → B (motor fiscal). Cada fase se cierra en los dos CRMs antes de pasar a la siguiente.

## 14. Pendiente de Manuel / asesoría (antes de producción)

- Validar **textos de coletillas** (§7.3).
- Confirmar **formato de numeración** definitivo (REQ-NUM-04).
- Confirmar el **tratamiento fiscal exacto de cada producto** (exento vs 21%).
- Confirmar **régimen B2C UE** para servicios digitales.
- Confirmar si la **sociedad** es fija por proyecto o elegible por factura.
