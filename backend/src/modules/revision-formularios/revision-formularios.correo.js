import crypto from 'node:crypto';
import * as P from '../../shared/services/email-plantilla.service.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { CRM_CORREOS } from '../../shared/config/crm.js';
import { textoAviso } from '../avisos-sistema/avisos.config.js';
import * as model from './revision-formularios.model.js';
import { DESTINATARIOS } from './revision-formularios.config.js';

/*
  El correo de la revisión: campus, qué pasa, desde cuándo y cuántas. Nunca nombres,
  teléfonos ni correos de alumnos, ni el texto del error, que puede llevarlos.
*/
const cuando = (iso) => new Date(iso).toLocaleString('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}).replace(', ', ' a las ');
const n = (cuantas, uno, varios) => (cuantas === 1 ? `1 ${uno}` : `${cuantas} ${varios}`);

export function frase(h) {
  const form = h.formulario ? `«${h.formulario}»: ` : '';
  const desde = `desde el ${cuando(h.desde_nuevas || h.desde)}`;
  return {
    errores: () => `${form}${n(h.nuevas, 'envío ha dado', 'envíos han dado')} error y no ${h.nuevas === 1 ? 'ha' : 'han'} creado prospecto, ${desde}.`,
    muestra: () => `${form}${n(h.nuevas, 'envío se quedó', 'envíos se quedaron')} de muestra en el modo escucha y no ${h.nuevas === 1 ? 'creó' : 'crearon'} prospecto, ${desde}.`,
    escucha: () => `${form}está en modo escucha ${desde}. El próximo envío no creará prospecto.`,
    dobles: () => `${n(h.nuevas, 'alta repetida', 'altas repetidas')} con el mismo correo en menos de 15 minutos, ${desde}.`,
    cruce: () => `${form}${n(h.nuevas, 'envío de la web no está', 'envíos de la web no están')} en el CRM, ${desde}.`,
    sin_mirar: () => `No se ha podido mirar ${h.que}: ${h.motivo}.`,
  }[h.tipo]();
}

export function correoDeLaRevision(hallazgos) {
  const porCampus = new Map();
  for (const h of hallazgos) porCampus.set(h.campus || 'Todos los campus', [...(porCampus.get(h.campus || 'Todos los campus') || []), h]);
  const titulo = hallazgos.length === 1 ? 'Los formularios de las webs tienen 1 aviso' : `Los formularios de las webs tienen ${hallazgos.length} avisos`;
  return {
    asunto: `Formularios de las webs · ${n(hallazgos.length, 'aviso', 'avisos')}`,
    ...P.correo({
      proyecto: CRM_CORREOS.marca || { nombre: CRM_CORREOS.nombre },
      titulo, resumen: [...porCampus.keys()].join(', '),
      bloques: [
        ...[...porCampus].flatMap(([campus, lista]) => [P.seccion(campus), ...lista.map((h) => P.parrafo(P.esc(frase(h))))]),
        P.boton({ texto: 'Ver los formularios', url: P.enlace('conexion/webhooks/prospectos') }),
        P.nota('Solo llega si hay algo nuevo. Lo que ya se avisó no se repite.'),
      ],
    }),
  };
}

/** true si salió (o ya había salido). Un fallo de envío se lanza, para reintentarlo. */
export async function avisar(hallazgos) {
  const puestos = String(textoAviso(DESTINATARIOS)).split(/[,;\s]+/).filter(Boolean);
  const para = puestos.length ? puestos : (await model.superAdmins()).map((u) => u.email);
  if (!para.length) throw new Error('Revisión de formularios: no hay a quién avisar');
  const { asunto, ...correo } = correoDeLaRevision(hallazgos);
  const huella = crypto.createHash('sha256').update(JSON.stringify(hallazgos.map((h) => [h.clave, h.marca]))).digest('hex').slice(0, 24);
  const r = await sendEmail({
    to: para.join(','), subject: asunto, ...correo, cuenta: 'crm', tags: ['revision-formularios'], clave: `revision-formularios-${huella}`,
  });
  if (r?.sent || r?.repetido) return true;
  if (r?.reason === 'FRENO_DE_PRUEBAS') return false;
  throw new Error(`Revisión de formularios: el correo no salió (${r?.reason || 'sin respuesta'})`);
}
