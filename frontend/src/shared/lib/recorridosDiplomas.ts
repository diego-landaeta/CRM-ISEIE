import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * EL RECORRIDO DE «DIPLOMAS» (#954; gemela CRM#1340).
 *
 * Soporte ISEIE #3: se emitió el diploma ISEIE-2026-000035-VLFQ sin haber validado
 * antes el temario, y hubo que revertirlo y emitirlo otra vez, con otro número. Desde
 * la #954 (CRM#1340), «Aprobar y emitir» pide mirar el temario que se imprimirá y marcar «He
 * revisado el temario»; y si nadie lo ha revisado en «Editar», el botón dice «Revisar
 * el temario» y lleva ahí. Este recorrido cuenta ese paso, dentro del de siempre:
 * pestañas → temario → aprobar y emitir → mirar el PDF y enviarlo.
 *
 * El mismo modelo que `recorridosCobros.ts`, que es donde se registra. Solo importa
 * TIPOS de allí (sin ciclo de módulos). IGUAL EN LOS DOS CRM: mismos ids, anclajes y
 * textos; solo cambia la ruta (aquí `/matriculas/diplomas`; en el 360, `/clientes/matriculas/diplomas`).
 *
 * Lo ve quien ve Diplomas (ver, emitir o administrar). Los pasos de revisar y emitir
 * solo salen a quien emite: a quien solo mira, no se le explica un botón que no tiene.
 */

export type IdRecorridoDiplomas = 'diplomas';

type RecorridoDiplomas = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoDiplomas };

/** Lo que cambia entre los dos CRM: la ruta de la pantalla. */
const RUTA_DIPLOMAS = '/matriculas/diplomas';

export const RECORRIDOS_DIPLOMAS: Record<IdRecorridoDiplomas, RecorridoDiplomas> = {
  diplomas: {
    id: 'diplomas',
    rutas: [RUTA_DIPLOMAS],
    titulo: 'Diplomas: revisar y emitir',
    permiso: ['diplomas.view', 'diplomas.emit', 'diplomas.view_emisiones'],
    pantalla: ['modules/certifex/pages/CertifexDiplomasPage.tsx'],
    pasos: [
      {
        titulo: 'Qué es Diplomas',
        texto: 'Los diplomas que piden los alumnos al terminar su curso en Moodle, y los que ya se emitieron. Aquí se revisan los datos, se emite el diploma y se le envía al alumno. Son {pasos} pasos.',
      },
      {
        donde: anclaje('diplomas-pestanas'),
        titulo: 'Las pestañas',
        texto: '«Pendientes» es lo que hay que decidir. En «Emitidos» están los diplomas ya hechos; en «Rechazados» y «Revocados», lo que no siguió adelante.',
      },
      {
        donde: anclaje('diplomas-temario'),
        titulo: 'El temario que se imprime',
        texto: 'Debajo de cada formación, su programa: pulsa para ver los módulos. Es lo que saldrá en el diploma. Si la formación o los módulos no son los buenos, corrígelo con «Editar» antes de emitir.',
        permiso: 'diplomas.emit',
      },
      {
        donde: anclaje('diplomas-aprobar'),
        titulo: 'Revisar el temario',
        texto: 'Si el botón dice «Revisar el temario», nadie lo ha comprobado todavía: te lleva a «Editar». Elige la formación vendida (o pulsa «Es esta formación») o escribe los módulos, y guarda.',
        permiso: 'diplomas.emit',
      },
      {
        donde: anclaje('diplomas-aprobar'),
        titulo: 'Aprobar y emitir',
        texto: 'Antes de emitir te enseña el nombre de la formación y sus módulos, tal y como saldrán. Léelos y marca «He revisado el temario»: sin eso no se emite. No se avisa al alumno.',
        permiso: 'diplomas.emit',
      },
      {
        titulo: 'Mirar el PDF y enviarlo',
        texto: 'El diploma queda arriba, en «Emitidos, falta enviarlos al alumno». Abre su PDF y, si está bien, «Enviar diploma al alumno»: solo entonces le llega el correo.',
        permiso: 'diplomas.emit',
      },
      {
        titulo: 'Y listo',
        texto: FINAL,
      },
    ],
  },
};
