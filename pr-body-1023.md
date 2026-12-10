## Lo nuevo

| Dónde | Qué mirar |
|---|---|
| Ficha de la venta (`/ventas/:id`) | Nuevo aviso ámbar, junto a los de "cobrado no cuadra"/"cobrado de más": "Las facturas de esta venta no llevan el mismo IVA: revísalas antes de que el alumno lo note.", con enlace "Igualar IVA" (solo si se tiene el permiso `facturas.gestionar`). |
| Diálogo "Igualar el IVA de las facturas" | Selector de tratamiento destino (preseleccionado con el de la propia venta), tabla con la vista previa de base/IVA/total por factura. Las ya enviadas al cliente salen en gris con "Ya se envió: no se toca" y no se tocan al confirmar. |

![captura 1](attachment)
(reemplazar la línea de arriba arrastrando `crm-iseie-1023-aviso.png` encima de esta misma línea — no dentro de la tabla)

![captura 2](attachment)
(reemplazar la línea de arriba arrastrando `crm-iseie-1023-dialogo.png` encima de esta misma línea — no dentro de la tabla)

## Qué soluciona

Las facturas de una misma venta podían salir con tratamientos de IVA distintos (una exenta, otra con 21% incluido, otra con 21% sumado aparte) sin que nadie lo notara hasta que el alumno o contabilidad lo señalaba. Tarea delegada por Diego, sigue a #1006/#1021 de la misma ficha de venta.

**Causa raíz (incluida en este PR, no solo el aviso):** de los tres caminos que crean/convierten una factura, `_convertirProformaEnFactura` y `autoEmitirPorPago` ya leían correctamente `iva_exento`/`iva_pct` de la venta, pero `emitirFacturaDePago` — el más usado, una factura por cada cobro/cuota — forzaba siempre `ivaPct = 0` ("Servicios académicos: exentos de IVA"), ignorando por completo el IVA real de la venta. Es el único de los tres que no se actualizó cuando se añadió `iva_exento`/`iva_pct` por venta. Una venta con IVA al 21% podía así tener su primera factura (vía proforma) con IVA y la siguiente cuota (vía `emitirFacturaDePago`) forzada a exenta — el síntoma exacto del ticket. Se alinea `emitirFacturaDePago` con los otros dos caminos; `updateBorrador` (edición manual del IVA por factura) no se toca, es una función pensada para eso.

## Backend

- `invoices.model.js`: `emitirFacturaDePago` ahora deriva `ivaPct`/`base`/`ivaImporte` de `conv.iva_exento`/`conv.iva_pct` (igual que los otros dos caminos), en vez de forzar exenta siempre.
- `findAllByConversion`: la SELECT ya usada por `GET /invoices/by-conversion/:conversionId?todas=1` ahora trae también `iva_pct`, `iva_incluido`, `base_imponible`, `sent_at` (no hace falta tocar el controller, es passthrough).
- Nueva `igualarIvaFacturas({ conversionId, ivaPct, ivaIncluido, userId })`: recalcula `iva_importe`/`total` (la base imponible no cambia) de las facturas no anuladas y aún no enviadas al cliente; las ya enviadas se excluyen y se devuelven aparte. Verifica el mismo permiso que `corregir` (`esFacturaQueGestiona`). Deja su apunte en `user_activity_log` (`action: 'factura.igualar_iva'`), visible en el Registro con su propia etiqueta legible.
- Nueva ruta `POST /invoices/by-conversion/:conversionId/igualar-iva`, validada con zod.

## Frontend

- `SaleDetailPage.tsx`: calcula el tratamiento de cada factura viva (exenta/incluido/sumado) y muestra el aviso si hay más de un tratamiento distinto entre ellas.
- Nuevo `IgualarIvaDialog.tsx`: vista previa 100% client-side (misma fórmula que el backend), sin ida y vuelta al servidor hasta confirmar.

## QA

| Ronda | Qué se probó | Resultado |
|---|---|---|
| 1 | Backend: tests nuevos (`igualarIva1023.test.js`) — regresión de `emitirFacturaDePago` (ya no sale exenta con `iva_exento=false`, sigue exenta con `iva_exento=true`), detección por `by-conversion`, igualar excluye ya enviadas y anuladas, apunte en `user_activity_log`, permiso | 5/5 verde |
| 2 | Regresión completa de `invoices`/`registro` en backend | 49-50 ficheros / 482-503 tests verdes (1 fallo aislado de `facturasColaboradorCorreos.test.js` por pool de conexiones bajo carga, no relacionado; verde en aislado) |
| 3 | `npx eslint` del frontend tocado | sin errores |
| 4 | Manual en navegador: venta con 2 facturas vivas en distinto tratamiento (+1 anulada) | el aviso aparece; la anulada no cuenta para el desajuste |
| 5 | Manual: abrir el diálogo | el tratamiento destino sale preseleccionado con el de la propia venta; la factura ya enviada aparece en gris con su total actual (no la vista previa); la anulada no sale en la tabla |
| 6 | Manual: cambiar el destino a "Exenta" | se oculta el campo "% de IVA" y el total de la vista previa baja a la base sin IVA |
| 7 | Manual: cerrar el diálogo con Escape | se cierra con normalidad |
| 8 | Manual: cambiar el destino a "Con IVA incluido" | el % sigue visible y el total nuevo se recalcula bien (base 500 € al 21% → 605 €) |
| 9 | Manual: venta con todas sus facturas ya enviadas | ambas filas salen en gris "Ya se envió: no se toca"; el botón "Igualar IVA" del diálogo sale deshabilitado |
| 10 | Manual: venta sin facturas, venta con una sola factura, usuario sin el permiso `facturas.gestionar`, cierre con la X y con clic fuera del diálogo | el aviso no aparece sin facturas o con solo una; sin el permiso se ve el texto del aviso pero no el enlace "Igualar IVA"; ambas formas de cierre funcionan |
| 11 | Confirmar en una venta real (base→IVA→total) y verificar el resultado en BD y su etiqueta en el Registro | correcto en ambos casos |

Closes #1023

🤖 Generated with [Claude Code](https://claude.com/claude-code)
