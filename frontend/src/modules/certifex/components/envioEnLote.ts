import type { Diploma, MotivoSinEnviar, OmitidoPorCertifex } from '../api/certifex.api';

/**
 * #1201 · Diplomas › Emitidos: «Enviar al alumno (n)» en lote.
 *
 * Como «Aprobar y emitir (n)» en Pendientes: de lo elegido, lo que no se puede enviar se queda
 * fuera y la barra dice cuántos y por qué. La regla es la del servidor (`motivoSinEnviar`,
 * backend/src/modules/certifex/certifex.envios.js), que es la que manda: esto solo lo dice
 * antes de pulsar. Lo ya enviado, lo revocado, lo revertido y lo emitido fuera del CRM se
 * reenvían, si hace falta, de uno en uno («Reenviar» en su fila). Lo que se aprobó y no salió
 * (correo apagado, error) sí entra: es volver a intentarlo.
 */

/** Por qué no entra en el lote; null = entra. */
export function motivoSinEnviar(d: Pick<Diploma, 'revocada' | 'anulada' | 'aviso' | 'emitidoEnCrm' | 'sinCorreo' | 'entregado'>): MotivoSinEnviar | null {
  if (d.revocada) return 'revocado';
  if (d.anulada) return 'anulado';
  if (d.aviso?.resultado === 'enviado') return 'ya_enviado';
  // Entregado sin aviso del CRM: lo mandó Certifex por su cuenta (su panel o su cola).
  if (d.entregado === true && !d.aviso) return 'entregado';
  // Un Certifex/CRM anterior no manda la marca: se da por hecho que es del CRM (como `delCrm`).
  if (d.emitidoEnCrm === false) return 'fuera_del_crm';
  if (d.sinCorreo) return 'sin_correo';
  return null;
}

/**
 * Lo más grande que se manda de una vez desde el panel: una página (50). El servidor acepta 10
 * por llamada (Certifex genera el PDF y manda un correo por cada uno, y Certifex#146 frena lo
 * que pide a Moodle), así que son hasta 5 tandas seguidas.
 */
export const TOPE_ENVIO_LOTE = 50;
/** Por llamada: lo mismo que `TANDA_AVISOS_LOTE` del servidor. */
export const TANDA_ENVIO_LOTE = 10;

type Cuenta = Partial<Record<MotivoSinEnviar, number>>;

/** Cuántos se quedan fuera, por motivo. */
export function contarFuera(ds: Parameters<typeof motivoSinEnviar>[0][]): Cuenta {
  const c: Cuenta = {};
  for (const d of ds) {
    const m = motivoSinEnviar(d);
    if (m) c[m] = (c[m] ?? 0) + 1;
  }
  return c;
}

/** En el orden en que se dicen. */
const ORDEN: MotivoSinEnviar[] = ['ya_enviado', 'entregado', 'sin_correo', 'fuera_del_crm', 'revocado', 'anulado', 'en_curso', 'no_encontrado'];
const ROTULO: Record<MotivoSinEnviar, [string, string]> = {
  ya_enviado: ['ya enviado', 'ya enviados'],
  entregado: ['ya entregado por Certifex', 'ya entregados por Certifex'],
  sin_correo: ['sin correo en la ficha', 'sin correo en la ficha'],
  fuera_del_crm: ['emitido fuera del CRM', 'emitidos fuera del CRM'],
  revocado: ['revocado', 'revocados'],
  anulado: ['revertido', 'revertidos'],
  en_curso: ['enviándose ya', 'enviándose ya'],
  no_encontrado: ['que Certifex no tiene', 'que Certifex no tiene'],
};

/**
 * Una tanda que falla sin respuesta clara (Certifex no contestó a tiempo, nginx cortó, la red):
 * puede que alguno sí haya salido. Se dice así, no «no responde», para que nadie lo reintente a
 * ciegas y lo mande dos veces (QA de la #1201). Un 4xx sí es claro: se enseña tal cual.
 */
export const TANDA_SIN_CONFIRMAR = 'Puede que algunos se hayan enviado: refresca la lista antes de volver a enviar.';
/**
 * Sin red, el navegador rechaza con «TypeError: Failed to fetch» (Chrome), «NetworkError…»
 * (Firefox) o «Load failed» (Safari), en inglés: se dice en castellano (QA en navegador).
 */
export const SIN_CONEXION = 'No hay conexión con el servidor: refresca la lista antes de volver a enviar.';
const ES_DE_RED = /failed to fetch|networkerror|load failed|network request failed/i;
export function errorDeTanda(e: unknown): string {
  const status = (e as { status?: number })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) return (e as Error).message || 'No se pudo enviar';
  if (typeof status !== 'number' && (e instanceof TypeError || ES_DE_RED.test(String((e as Error)?.message ?? '')))) return SIN_CONEXION;
  return TANDA_SIN_CONFIRMAR;
}

/** «2 ya enviados · 1 sin correo en la ficha»; vacío si no queda ninguno fuera. */
export function textoMotivos(c: Cuenta): string {
  return ORDEN.filter((m) => (c[m] ?? 0) > 0).map((m) => `${c[m]} ${ROTULO[m][c[m] === 1 ? 0 : 1]}`).join(' · ');
}

/** Lo que dice la barra: «3 se quedan fuera: 2 ya enviados · 1 sin correo en la ficha». */
export function textoFuera(c: Cuenta): string {
  const n = Object.values(c).reduce((a, b) => a + (b ?? 0), 0);
  if (!n) return '';
  return `${n} ${n === 1 ? 'se queda' : 'se quedan'} fuera: ${textoMotivos(c)}`;
}

/**
 * #1611 · Lo que el alumno ya tenía. «Enviar al alumno» (uno o en lote) pide a Certifex que no
 * mande lo que ya salió (`soloSinEnviar`): Certifex lo mira dentro del cerrojo del diploma, así
 * que lo sabe aunque lo mandara otro CRM, su panel o un intento que se cortó. Eso no es un error:
 * se dice aparte, «ya se le había enviado», y no en la lista de lo que no se pudo completar.
 */
export const YA_LO_TENIA: Record<OmitidoPorCertifex, string> = {
  ya_enviado: 'Ya se le había enviado: no se le ha vuelto a mandar. Para mandarlo otra vez, «Reenviar».',
  entregado: 'Ya se le entregó desde Certifex: no se le ha vuelto a mandar. Para mandarlo otra vez, «Reenviar».',
};

/** ¿Es un «ya lo tenía»? Vale para el `omitido` de Certifex y para el `motivo` de un omitido del lote. */
export const yaLoTenia = (m: unknown): m is OmitidoPorCertifex => m === 'ya_enviado' || m === 'entregado';

/** La cabecera de la lista: «1 ya lo tenía: no se le ha vuelto a mandar». */
export function textoYaLoTenian(n: number): string {
  return n === 1 ? '1 ya lo tenía: no se le ha vuelto a mandar' : `${n} ya lo tenían: no se les ha vuelto a mandar`;
}

/**
 * El aviso al acabar un envío (de uno o en lote), sin contar el caso del correo apagado, que va
 * aparte. `yaLoTenian`: el motivo de cada uno que Certifex (o el lote) no volvió a mandar;
 * `sinEnviar`: los que no salieron por otra cosa (su motivo va en pantalla).
 */
export function resumenDelEnvio({ enviados, yaLoTenian, sinEnviar }: { enviados: number; yaLoTenian: OmitidoPorCertifex[]; sinEnviar: number }): { title: string; description?: string; destructive: boolean } {
  const ya = yaLoTenian.length;
  if (!enviados && !sinEnviar && ya === 1) {
    return {
      title: yaLoTenian[0] === 'entregado' ? 'Ya se le entregó desde Certifex' : 'Ya se le había enviado',
      description: 'No se le ha vuelto a mandar. Para mandarlo otra vez, «Reenviar».',
      destructive: false,
    };
  }
  if (!enviados && !sinEnviar && ya > 1) {
    return {
      title: `Ya lo tenían: ninguno de los ${ya} se ha vuelto a mandar`,
      description: 'Para mandar alguno otra vez, «Reenviar» desde su fila.',
      destructive: false,
    };
  }
  const partes = [
    ya ? (ya === 1 ? '1 ya lo tenía: no se le ha vuelto a mandar.' : `${ya} ya lo tenían: no se les ha vuelto a mandar.`) : '',
    sinEnviar ? `${sinEnviar} sin enviar: el motivo, en pantalla.` : '',
  ].filter(Boolean);
  return {
    title: `${enviados} ${enviados === 1 ? 'diploma enviado' : 'diplomas enviados'} al alumno`,
    description: partes.length ? partes.join(' ') : undefined,
    destructive: !enviados && !ya && sinEnviar > 0,
  };
}
