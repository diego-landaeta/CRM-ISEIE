import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * EL RECORRIDO DE «APOSTILLAS DE LA HAYA» (CRM#1298 / CRM-ISEIE#913). Diego,
 * 30/11: «el apostillamiento está raro, no se entiende, no hay recorrido». De
 * dónde sale cada apostilla (la venta, con su «Adicionales»), qué pasos tiene y
 * qué toca hacer en cada uno.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registra. Solo
 * importa TIPOS de allí (sin ciclo de módulos). IGUAL EN LOS DOS CRM: mismos
 * ids, anclajes y textos; solo cambia la ruta (aquí /clients/apostillas, en el 360 /clientes/apostillas).
 */

export type IdRecorridoApostillas = 'apostillas';

type RecorridoApostillas = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoApostillas };

export const RECORRIDOS_APOSTILLAS: Record<IdRecorridoApostillas, RecorridoApostillas> = {
  apostillas: {
    id: 'apostillas',
    rutas: ['/clients/apostillas'],
    titulo: 'Apostillas de La Haya',
    permiso: 'apostillas.view',
    pantalla: ['modules/apostillas/pages/ApostillasPage.tsx'],
    pasos: [
      {
        titulo: 'Qué es esta pantalla',
        texto: 'Cada apostilla que se vende, en qué paso va y quién la lleva. Al alumno no se le escribe nada desde aquí: los avisos son para el equipo. Son {pasos} pasos.',
      },
      {
        donde: anclaje('apostillas-como'),
        titulo: 'De dónde sale cada una',
        texto: 'Se vende en la venta: en «Adicionales», marca «Apostilla de La Haya» y su precio (o añádela luego desde la ficha de la venta). Cuenta en la venta y sale como línea aparte en la factura. Al guardar, la apostilla aparece aquí sola.',
      },
      {
        donde: anclaje('apostillas-como'),
        titulo: 'Los pasos, en orden',
        texto: 'Por iniciar → Documentación → En trámite → Apostillada → Enviada → Entregada. Debajo de cada paso dice qué hay que hacer para pasar al siguiente.',
      },
      {
        donde: anclaje('apostillas-cifras'),
        titulo: 'Las cifras',
        texto: 'Cuántas hay, cuánto se ha vendido y cobrado, y cuántas van por cada paso.',
      },
      {
        donde: anclaje('apostillas-filtros'),
        titulo: 'Buscar y filtrar',
        texto: '«Sin asociar» son cobros de un link de apostilla que no se sabe de quién son: hay que unirlos a su cliente. «Solo atascadas» enseña las que llevan demasiados días en el mismo paso.',
      },
      {
        donde: anclaje('apostillas-lista'),
        titulo: 'Qué toca ahora',
        texto: 'Cada apostilla con su paso y lo siguiente que hay que hacer. En amarillo, las atascadas. Pulsa una para abrir su ficha: ahí se cambia de paso, se suben los documentos y queda el historial.',
      },
      {
        donde: anclaje('apostillas-nueva'),
        permiso: 'apostillas.asociar',
        titulo: 'Nueva apostilla',
        texto: 'Solo para una apostilla cuyo cobro no está en el CRM. Las que se venden en la venta se crean solas.',
      },
      {
        donde: anclaje('apostillas-aviso'),
        permiso: 'apostillas.config',
        titulo: 'Aviso de atascadas',
        texto: 'A los cuántos días en el mismo paso avisa a su gestora en la campana, por campus.',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
