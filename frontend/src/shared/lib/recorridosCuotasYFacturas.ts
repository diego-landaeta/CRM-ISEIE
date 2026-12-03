import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * EL RECORRIDO «CUOTAS Y FACTURAS» (CRM#1338). Soporte del 360 #1 y #9, ISEIE #6:
 * en las ventas a cuotas las gestoras no sabían qué documento les iba a salir
 * al registrar un cobro ni qué documento tenía cada cuota. En la ficha de la
 * venta: un documento por cuota, cómo abrirlo, qué hacer si falta y lo que
 * dice el CRM antes de guardar un cobro.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registra. Solo
 * importa TIPOS de allí (sin ciclo de módulos). IGUAL EN LOS DOS CRM: mismos
 * ids, anclajes y textos (la gemela de CRM-ISEIE es la #952).
 */

export type IdRecorridoCuotasYFacturas = 'cuotas-y-facturas';

type RecorridoCuotasYFacturas = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoCuotasYFacturas };

export const RECORRIDOS_CUOTAS_Y_FACTURAS: Record<IdRecorridoCuotasYFacturas, RecorridoCuotasYFacturas> = {
  'cuotas-y-facturas': {
    id: 'cuotas-y-facturas',
    rutas: ['/finanzas/ventas/:id'],
    titulo: 'Cuotas y facturas',
    permiso: 'conversions.view',
    pantalla: [
      'modules/sales/pages/SaleDetailPage.tsx',
      'modules/sales/components/DocumentoCuota.tsx',
    ],
    pasos: [
      {
        titulo: 'Cuotas y facturas',
        texto: 'Qué documento lleva cada cuota de esta venta y qué hacer si le falta. Son {pasos} pasos.',
      },
      {
        donde: anclaje('venta-cuotas-factura'),
        titulo: 'Un documento por cuota',
        texto: 'Cada cuota cobrada lleva su factura. Si la venta se facturó entera de una vez, todas van en esa factura («por el total»). Si tiene una proforma, las cuotas van con ella hasta que pasa a ser la factura, con el mismo número.',
      },
      {
        donde: anclaje('cuota-documento'),
        titulo: 'Ábrelo aquí',
        texto: 'Pulsa el número para ver el PDF. «Sin factura hasta que se cobre»: la cuota aún no se ha cobrado y no lleva documento.',
      },
      {
        donde: anclaje('cuota-documento-accion'),
        titulo: 'Si falta la factura',
        texto: 'Cobrada y sin factura: con «Emitir factura» la sacas aquí mismo, con su número (si hay proforma, la convierte en factura). Si no te sale el botón, espera en la cola de facturación y la emite administración. No hagas una proforma para lo ya cobrado.',
      },
      {
        titulo: 'Antes de cobrar',
        texto: 'Al cobrar una cuota («Marcar pagada» en las cuotas de la venta) o registrar un abono, antes de guardar te dice qué saldrá: «Al guardar sale la factura … por …», que va con la proforma, o que no sale todavía y por qué.',
      },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
};
