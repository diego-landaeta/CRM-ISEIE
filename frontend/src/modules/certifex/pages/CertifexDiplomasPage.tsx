import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowClockwise, ArrowCounterClockwise, ArrowSquareOut, BookOpenText, Certificate, CheckCircle, DownloadSimple, Envelope, Eye, FileXls, FilePdf,
  FlagCheckered, HourglassMedium, LinkSimple, NotePencil, PaperPlaneTilt, PencilSimple, PlugsConnected, Plus, Printer, Prohibit, SealCheck, Signature, TextT, Trash, UploadSimple, Warning, X, XCircle,
} from '@phosphor-icons/react';
import { toast, useToast } from '@/shared/hooks/useToast';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import KpiCard from '@/shared/components/ui/KpiCard';
import Card, { CardSection } from '@/shared/components/ui/Card';
import EmptyState from '@/shared/components/ui/EmptyState';
import StatusDot from '@/shared/components/ui/StatusDot';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import Select from '@/shared/components/ui/Select';
import SearchableSelect from '@/shared/components/ui/SearchableSelect';
import Portal from '@/shared/components/ui/portal';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/utils';
import { copyToClipboard } from '@/shared/lib/clipboard';
import { runExport, type ExportColumn } from '@/shared/lib/export';
import client from '@/shared/api/client';
import { useProjectContextOpcional } from '@/contexts/ProjectContext';
import { centroDelProyecto } from '../lib/centroDelProyecto';
import {
  diplomasApi, emisionesApi,
  type CambiosSolicitud, type CampusCertifex, type CatalogoDelCampus, type ConexionCertifex, type CursoCertifex, type Diploma, type FiltroAviso,
  type OmitidoPorCertifex, type PestanaDiplomas, type ProgramaDelCrm, type ProgramaOficial, type RespuestaAvisosLote, type ResultadoAprobarEmitir, type ResumenDiplomas, type Solicitud, type Terminado,
} from '../api/certifex.api';
import {
  Avance, AvisoCasiListo, AvisoDireccionPublica, avisoSinTerminar, Buscador, EnElCrmEtiqueta, Entregas, Etiqueta, FIRMA_EN_DIPLOMA, PON_EL_DNI, Pestana, TITULO_SIN_DNI, tieneDni,
} from '../components/piezas';
import EnviosBrevo, { fechaHoraMadrid } from '../components/EnviosBrevo';
import { dia, EtiquetaDiploma, leerConfirmacion, textoRecordatorios } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';
import {
  contarFuera, errorDeTanda, motivoSinEnviar, resumenDelEnvio, TANDA_ENVIO_LOTE, textoFuera, textoMotivos, textoYaLoTenian, TOPE_ENVIO_LOTE, YA_LO_TENIA, yaLoTenia,
} from '../components/envioEnLote';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import {
  CasillaTemarioRevisado, REVISAR_EL_TEMARIO, TemarioQueSeImprime, temarioValidado, textoSinTemario, TITULO_REVISAR_TEMARIO,
} from '../components/temarioRevisado';

/**
 * Certifex · Diplomas (#272): lo que los alumnos piden desde Moodle y los diplomas ya
 * emitidos, en cinco pestañas: Pendientes · Terminaron sin pedir · Emitidos · Rechazados ·
 * Revocados. («Emitidos» conserva la clave `enviados` en la URL, por los enlaces que ya hay.)
 *
 * El recorrido, con las decisiones del 08/10:
 *  1. El alumno termina, escribe su nombre (sin DNI) y lo pide. Llega aquí y suena la
 *     campana. El nombre que escribió es el que se imprime: va destacado junto al de
 *     Moodle para revisarlo.
 *  2. El DNI (o NIE o pasaporte) se pone aquí («Sin DNI · Poner») y es OBLIGATORIO (Diego,
 *     20/10): sin él, «Aprobar y emitir» y «Emitir» no se pueden pulsar, y el servidor
 *     tampoco lo aprueba ni lo emite. La firma del alumno no va (FIRMA_EN_DIPLOMA).
 *  3. «Aprobar y emitir»: visto bueno y diploma, en un paso. NO avisa al alumno. Antes, el
 *     temario que se imprimirá tiene que estar revisado (#954): sin elegir la formación ni
 *     escribir el programa en «Editar», el botón dice «Revisar el temario» y lleva ahí; al
 *     emitir, se ve la formación con sus módulos y hay que marcar «He revisado el temario».
 *  4. El diploma queda «pendiente de aviso»: se ve el PDF y, si está bien, «Enviar
 *     diploma al alumno». Solo entonces sale el correo, y solo si una persona lo aprueba.
 *  5. Un nombre mal escrito se CORRIGE (mismo número, queda registrado); revocar es para
 *     lo que no debía emitirse.
 */


/** #351: qué decir de un número revertido: con cuál se volvió a emitir y cuál vale hoy. */
function textoReemision(a: { sustituidaPor: string | null; vigente?: string | null; cursoCerrado?: boolean } | null | undefined): string {
  // Un diploma de ese curso se revocó (el reemitido, uno posterior de la cadena u otro: no se sabe
  // cuál): el curso quedó cerrado para esa persona y no se emite otro. Se mira ANTES que si se
  // reemitió, como en el buscador (`rotuloAnulado`): sin reemitir, no está para volver a emitirlo.
  if (a?.cursoCerrado) {
    return a.sustituidaPor
      ? `Se volvió a emitir con ${a.sustituidaPor}, y después se revocó un diploma de ese curso: queda cerrado para el alumno, no se vuelve a emitir.`
      : 'Se revocó un diploma de ese curso: queda cerrado para el alumno, no se vuelve a emitir.';
  }
  if (!a?.sustituidaPor) return 'Está en «Aprobados sin diploma» para volver a emitirlo.';
  if (a.vigente === undefined || a.vigente === a.sustituidaPor) return `Se volvió a emitir con ${a.sustituidaPor}.`;
  return a.vigente
    ? `Se volvió a emitir con ${a.sustituidaPor}, que también se revirtió; hoy vale ${a.vigente}.`
    : `Se volvió a emitir con ${a.sustituidaPor}, que también se revirtió; aún no tiene otro.`;
}

const PESTANAS: { clave: PestanaDiplomas; rotulo: string }[] = [
  { clave: 'pendientes', rotulo: 'Pendientes' },
  { clave: 'terminados', rotulo: 'Terminaron sin pedir' },
  { clave: 'enviados', rotulo: 'Emitidos' },
  { clave: 'rechazados', rotulo: 'Rechazados' },
  { clave: 'revocados', rotulo: 'Revocados' },
  // #351: el historial de lo revertido (el número anulado), también después de reemitir.
  { clave: 'revertidos', rotulo: 'Revertidos' },
];

/** Por llamada: emitir baja el expediente de Moodle en serie (ver TANDA_EMITIR en Emisiones). */
const TANDA_EMITIR = 10;
/** Cada aviso genera el PDF y manda un correo: tandas cortas para no pasar del minuto de nginx. */
const TANDA_AVISOS = 10;
const TAM = 50;

const fecha = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' })
  : '—');
const fechaHora = (iso: string | null | undefined) => (iso
  ? new Date(iso).toLocaleString('es', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');
const sinAcentos = (t: string) => t.toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
const hoy = () => new Date().toLocaleDateString('sv-SE');
/** Para Excel: «09/10/2026 14:30», en hora de Madrid (la de la oficina), como texto. */
const fechaExcel = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
};

/** Lo mismo que piden Certifex y el servidor del CRM al motivo de rechazar, revocar o corregir. */
const MOTIVO_MIN = 3;
const MOTIVO_MAX = 500;

/**
 * El nombre tal y como saldrá en el diploma: la MISMA regla que Certifex y el servidor
 * del CRM (letras, espacios, apóstrofo, guion y punto; de 3 a 160; nombre y apellido).
 * El apóstrofo tipográfico (O’Neill) vale como el recto. null si no es un nombre válido.
 */
function nombreValido(v: string): string | null {
  const s = v.normalize('NFC').replace(/[‘’ʼ]/g, "'").replace(/[‐‑]/g, '-').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > 160 || !s.includes(' ') || !/^\p{L}[\p{L}\p{M}' .-]*\p{L}\.?$/u.test(s)) return null;
  if (/\p{M}{3,}/u.test(s)) return null;
  return s;
}
const MSG_NOMBRE = 'Escribe el nombre completo (nombre y apellidos), de 3 a 160 caracteres, solo con letras.';

/** El DNI como lo guarda Certifex: en mayúsculas y sin espacios de más. */
const normalizarDni = (t: string) => t.replace(/\s+/g, ' ').trim().toUpperCase();
/** La misma regla que el servidor (`dniDiploma`): letras y números, con «-» o «.» por dentro; de 5 a 20. */
const errorDeDni = (n: string) => (n && (!/^[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?$/.test(n) || n.replace(/[.-]/g, '').length < 5 || n.replace(/[.-]/g, '').length > 20)
  ? 'Solo letras y números (con «-» o «.» por dentro), de 5 a 20.' : null);
const MSG_FALTA_DNI = 'Falta el DNI (o NIE o pasaporte): es obligatorio en el diploma.';

/**
 * Tipo de documento que se imprime delante del número (Diego, 14/12/2026: una alumna mexicana
 * dio su CURP y el diploma decía «DNI»). «DNI» es el de siempre (se guarda como vacío).
 */
const TIPOS_DOCUMENTO = ['DNI', 'NIE', 'Pasaporte', 'CURP', 'INE', 'Cédula', 'C.C.', 'C.I.', 'DPI', 'RUT', 'RUN', 'CPF'];

/** Desplegable del tipo de documento, a la izquierda del número. */
function SelectorTipoDocumento({ valor, alCambiar, className }: { valor: string; alCambiar: (v: string) => void; className: string }) {
  const opciones = TIPOS_DOCUMENTO.includes(valor) ? TIPOS_DOCUMENTO : [...TIPOS_DOCUMENTO, valor];
  return (
    <select value={valor} onChange={(e) => alCambiar(e.target.value)} aria-label="Tipo de documento" className={cn(className, 'w-32 shrink-0 px-2')}>
      {opciones.map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}

/** Lo que se añade al aviso de un lote si el servidor dejó alguna fuera por el DNI. */
const avisoSinDni = (res: ResultadoAprobarEmitir[]) => {
  const n = res.filter((r) => r.codigo === 'FALTA_DNI').length;
  return n ? ` ${n} sin DNI, que es obligatorio: ponlo con «Sin DNI · Poner» y vuelve a emitir.` : '';
};

/** «8,8 · aprobado desde 5». */
const notaTexto = (nota: number | null, umbral: number | null) => (nota == null
  ? '—'
  : `${nota.toLocaleString('es', { maximumFractionDigits: 2 })}${umbral != null ? ` · aprobado desde ${umbral.toLocaleString('es', { maximumFractionDigits: 2 })}` : ''}`);

/** `n`: cuántos diplomas cuenta la línea («15 más: sin intentar»); sin él, uno. */
type Fallo = { quien: string; error: string; n?: number };
/** Los diplomas de una lista de fallos, no sus líneas (QA de la #1201). */
const cuantos = (fs: Fallo[]) => fs.reduce((t, f) => t + (f.n ?? 1), 0);

/**
 * #791 (QA del 26/11): a quien se le pidieron los datos y aún no contestó (o corrigió y su
 * corrección no se ha pasado a Certifex) no se le ofrece «Aprobar y emitir», ni de uno en uno
 * ni en lote. La casilla se puede marcar (para rechazar en lote), pero el lote lo deja fuera y lo
 * dice. El servidor lo bloquea igual (`bloqueosDeConfirmacion`); esto lo dice antes.
 */
type FueraPorConfirmacion = { alumno: number; sinPasar: number };
const esperaAlAlumno = (c: Solicitud) => {
  const datos = c.confirmacion ? leerConfirmacion(c.confirmacion) : null;
  return !!datos && !datos.puedeEmitir;
};
const textoFueraPorConfirmacion = ({ alumno, sinPasar }: FueraPorConfirmacion) => [
  alumno > 0 && `${alumno} ${alumno === 1 ? 'espera' : 'esperan'} al alumno: no se ${alumno === 1 ? 'emite' : 'emiten'}`,
  sinPasar > 0 && `${sinPasar} con datos corregidos sin pasar a Certifex: no se ${sinPasar === 1 ? 'emite' : 'emiten'}`,
].filter(Boolean).join(' · ');

type Dialogo =
  | null
  // `sinDni`: las que se quedaron fuera por no tener DNI (se dice en la confirmación).
  // `esperando`: las que se quedaron fuera por esperar al alumno (#791, `esperaAlAlumno`).
  // `sinTemario` (#954): las que se quedaron fuera por no tener el temario revisado.
  | { tipo: 'aprobarEmitir'; ids: number[]; sinDni?: number; esperando?: FueraPorConfirmacion; sinTemario?: number }
  | { tipo: 'emitir'; ids: number[]; sinDni?: number }
  | { tipo: 'rechazar'; ids: number[] }
  // `lote` (#1201): «Enviar al alumno (n)» de Emitidos; `omitidos`, lo que se quedó fuera y por qué.
  | { tipo: 'avisos'; exps: string[]; reenvio: boolean; fuera?: boolean; lote?: boolean; omitidos?: string }
  | { tipo: 'avisoRechazo'; ids: number[] }
  | { tipo: 'revocar'; d: Diploma }
  // #351: un diploma de «Emitidos, falta enviarlos» (la fila trae la matrícula y el diploma).
  | { tipo: 'revertir'; nexpediente: string; quien: string }
  // `campo` (10/12/2026): el nombre del alumno o el título del diploma.
  | { tipo: 'corregir'; d: Diploma; campo: CampoCorregible };

const ROTULO_AVISO: Record<string, string> = {
  enviado: 'enviado',
  correo_apagado: 'correo apagado en el servidor',
  sin_correo: 'sin correo',
  error: 'error al enviar',
};

async function enTandas<T, R>(xs: T[], n: number, fn: (lote: T[]) => Promise<R[]>, avance?: (hechas: number) => void) {
  const out: R[] = [];
  for (let i = 0; i < xs.length; i += n) {
    out.push(...(await fn(xs.slice(i, i + n))));
    avance?.(Math.min(i + n, xs.length));
  }
  return out;
}

// ─────────────────────────────────────────────────────────────── piezas

/** El nombre que se imprimirá, destacado, y el de Moodle debajo para compararlo. */
function NombreDiploma({ c }: { c: Solicitud }) {
  const pedido = c.solicitud?.nombre?.trim() || '';
  const moodle = c.titular.nombre?.trim() || '';
  const igual = pedido && moodle && pedido === moodle;
  const casi = !igual && pedido && moodle && sinAcentos(pedido) === sinAcentos(moodle);
  const revisado = c.solicitud?.revisado;
  const delAlumno = c.solicitud?.nombreAlumno?.trim() || '';
  return (
    <div className="min-w-0 max-w-[280px]">
      <div className="truncate text-[15px] font-semibold text-foreground" title={pedido || undefined}>
        {pedido || <span className="italic text-muted-foreground">Sin nombre</span>}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="truncate" title={moodle || undefined}>En Moodle: {moodle || '—'}</span>
        {pedido && moodle && !igual && (
          casi ? <Etiqueta tono="neutral">Tildes o mayúsculas</Etiqueta> : <Etiqueta tono="warning">Distinto de Moodle</Etiqueta>
        )}
        {revisado && (
          <span title={`Revisado por ${revisado.por} el ${fechaHora(revisado.en)}${delAlumno && delAlumno !== pedido ? `. Lo escribió el alumno: ${delAlumno}` : ''}`}>
            <Etiqueta tono="info">Nombre revisado</Etiqueta>
          </span>
        )}
      </div>
    </div>
  );
}

/** El título que llevará el diploma, si alguien lo cambió a mano antes de emitir (#1124). */
function TituloCambiado({ c }: { c: Solicitud }) {
  const t = c.edicion?.tituloEditado;
  if (!t) return null;
  return (
    <div className="mt-1 max-w-[260px]">
      <Etiqueta tono="info">Título cambiado a mano</Etiqueta>
      <div className="mt-0.5 truncate text-xs text-info-soft-foreground" title={`El diploma dirá: ${t}`}>El diploma dirá: {t}</div>
    </div>
  );
}

/** El correo con el que se busca al alumno en el CRM, si alguien lo revisó a mano. */
function CorreoDelAlumno({ c }: { c: Solicitud }) {
  return (
    <>
      <div className="mt-0.5 max-w-[280px] truncate text-xs text-muted-foreground" title={c.titular.email ?? undefined}>{c.titular.email || 'sin correo'}</div>
      {c.edicion?.emailCrm && (
        <div className="mt-0.5 max-w-[280px] truncate text-xs text-info-soft-foreground" title={`Se busca en el CRM con ${c.edicion.emailCrm} (revisado a mano)`}>
          En el CRM: {c.edicion.emailCrm}
        </div>
      )}
    </>
  );
}

// «1.500 h»: en español `toLocaleString` no agrupa los números de cuatro cifras.
const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const resumenPrograma = (p: ProgramaOficial) => [
  p.horas ? `${miles(p.horas)} h` : null,
  p.modulos.length ? `${p.modulos.length} ${p.modulos.length === 1 ? 'módulo' : 'módulos'}` : null,
].filter(Boolean).join(' · ');

/** La lista de módulos, plegada: se abre para revisarla antes de aprobar. */
function Modulos({ programa, rotulo }: { programa: ProgramaOficial; rotulo: string }) {
  return (
    <details className="group mt-1 max-w-[280px] text-xs">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-success-soft-foreground hover:underline focus:outline-none focus:ring-2 focus:ring-primary/40">
        <BookOpenText size={13} /> {rotulo}
      </summary>
      {programa.modulos.length > 0 && (
        <ol className="mt-1 list-decimal space-y-0.5 rounded-md border border-border bg-muted/30 py-1.5 pl-6 pr-2 text-muted-foreground">
          {programa.modulos.map((m, i) => (
            <li key={i}><span className="text-foreground">{m.titulo}</span>{m.horas != null && <span className="tabular-nums"> · {m.horas} h</span>}</li>
          ))}
        </ol>
      )}
    </details>
  );
}

/**
 * Lo que se imprimirá en el diploma si se aprueba ahora: el programa de la formación
 * vendida (horas y módulos), o el aviso de que se usará lo de Moodle, con el motivo.
 */
/**
 * ¿La solicitud va sobre una matrícula de Moodle? Las creadas desde cero en el CRM llevan
 * una referencia de curso desde 900.000.000 (Certifex, REF_CURSO_CRM); las de Moodle, el id
 * de su curso. Con Moodle, si el catálogo no trae módulos se imprimen los del curso de Moodle.
 */
const esDeMoodle = (c: Solicitud) => Number(c.curso?.ref) > 0 && Number(c.curso.ref) < 900_000_000;

function ProgramaAImprimir({ p, deMoodle = false }: { p: ProgramaDelCrm | null | undefined; deMoodle?: boolean }) {
  if (p === undefined) return null;
  if (p?.programa) {
    const rotulo = p.editado
      ? `Programa editado a mano · ${resumenPrograma(p.programa)}`
      : p.elegida ? `Formación elegida a mano · ${resumenPrograma(p.programa)}` : resumenPrograma(p.programa);
    return (
      <>
        <Modulos programa={p.programa} rotulo={rotulo} />
        {/* Diego, 19/10: «todo tiene que tener módulos». Academia IA no los tiene en
            ningún sitio: se escriben a mano en «Editar» antes de aprobar. */}
        {p.programa.modulos.length === 0 && (
          // Con matrícula de Moodle no falta nada: Certifex imprime los módulos del curso de
          // Moodle cuando el catálogo no trae (Carlos, 20/10: «que tome los datos de Moodle»).
          <div className="mt-1">{deMoodle
            ? <Etiqueta tono="info">Módulos: los del curso de Moodle</Etiqueta>
            : <Etiqueta tono="destructive">Sin módulos: escríbelos en «Editar»</Etiqueta>}</div>
        )}
        {p.elegida && p.formacion && (
          <p className="mt-0.5 max-w-[280px] truncate text-[11px] text-muted-foreground" title={p.formacion.nombre}>Formación: {p.formacion.nombre}</p>
        )}
      </>
    );
  }
  return (
    <div className="mt-1 max-w-[280px]" title={p?.motivo ?? undefined}>
      <Etiqueta tono="warning">Sin programa del CRM: se usará lo de Moodle</Etiqueta>
      {p?.motivo && <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{p.motivo}</p>}
    </div>
  );
}

/**
 * La firma del alumno en la fila (CRM #349): si la tiene, se dice; si no, se ofrece
 * subirla (abre «Revisar datos»). Sin el dato (no se pudo mirar), no se dice nada.
 */
function FirmaEnFila({ c, alSubir, deshabilitado }: { c: Solicitud; alSubir: () => void; deshabilitado?: boolean }) {
  if (c.firma === undefined) return null;
  if (c.firma) {
    return (
      <div className="mt-1" title={c.firma.origen === 'admision' ? 'La de su matrícula de admisión' : `Subida por ${c.firma.por ?? '—'}`}>
        <Etiqueta tono="success"><Signature size={12} className="mr-1 inline" />Con firma</Etiqueta>
      </div>
    );
  }
  return (
    <button type="button" onClick={alSubir} disabled={deshabilitado}
      className="mt-1 inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning-soft-foreground hover:bg-warning-soft/70 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50">
      <Signature size={12} /> Sin firma · Subir
    </button>
  );
}

/**
 * El DNI en la fila (Carlos, 20/10: «los DNI se colocan en el diploma»): si lo tiene, se ve;
 * si no, se ofrece ponerlo (abre «Revisar datos»). Es obligatorio (Diego, 20/10): sin él no
 * se emite, y el aviso lo dice en rojo.
 */
function DniEnFila({ c, alPoner, deshabilitado }: { c: Solicitud; alPoner: () => void; deshabilitado?: boolean }) {
  if (tieneDni(c)) {
    return <div className="mt-1"><Etiqueta tono="neutral">{c.titular.tipoDocumento || 'DNI'} {c.titular.dni}</Etiqueta></div>;
  }
  return (
    <button type="button" onClick={alPoner} disabled={deshabilitado} title={TITULO_SIN_DNI}
      className="mt-1 inline-flex items-center gap-1 rounded-md border border-destructive/40 bg-destructive-soft px-1.5 py-0.5 text-[11px] font-medium text-destructive-soft-foreground hover:bg-destructive-soft/70 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50">
      <Warning size={12} weight="bold" aria-hidden /> Sin DNI · Poner <span className="font-normal">(obligatorio)</span>
    </button>
  );
}

/** El fondo de cuadros para ver que la firma es transparente. */
const CUADROS = { backgroundImage: 'conic-gradient(#e5e7eb 25%, #ffffff 0 50%, #e5e7eb 0 75%, #ffffff 0)', backgroundSize: '16px 16px' };

/**
 * «Firma del alumno» en «Revisar datos antes de aprobar» (CRM #349; Diego, 19/10: «si no
 * la tiene debe salir para cargarla»). Se ve la que se imprimirá sobre «El interesado»
 * (la subida a mano o la de su matrícula de admisión) y se puede subir o cambiar. La
 * subida se guarda en el momento, sin esperar a «Guardar».
 */
function FirmaDelAlumnoBloque({ c, alCambiar }: { c: Solicitud; alCambiar: () => void }) {
  const [firma, setFirma] = useState(c.firma);
  const [url, setUrl] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!firma) { setUrl(null); return undefined; }
    let vivo = true;
    let u: string | null = null;
    setCargando(true);
    diplomasApi.firma(c.matriculaId)
      .then((b) => { if (vivo) { u = URL.createObjectURL(b); setUrl(u); setError(null); } })
      .catch((e) => { if (vivo) setError(`No se pudo ver la firma: ${(e as Error).message}`); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; if (u) URL.revokeObjectURL(u); };
  }, [c.matriculaId, firma, version]);

  async function subir(archivo: File | undefined) {
    if (!archivo || subiendo) return;
    setSubiendo(true);
    setError(null);
    try {
      const r = await diplomasApi.subirFirma(c.matriculaId, archivo);
      setFirma(r.data.firma ?? null);
      setVersion((v) => v + 1);
      alCambiar();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <fieldset className="min-w-0 rounded-md border border-border p-3 [min-inline-size:0]">
      <legend className="px-1 text-xs font-medium text-muted-foreground">Firma del alumno</legend>
      {firma ? (
        <>
          <div className="flex h-28 items-center justify-center overflow-hidden rounded-md border border-border" style={CUADROS}>
            {url ? <img src={url} alt="Firma del alumno" className="max-h-24 max-w-[90%] object-contain" />
              : <span className="text-xs text-muted-foreground">{cargando ? 'Cargando la firma…' : '—'}</span>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {firma.origen === 'admision'
              ? `La de su matrícula de admisión${firma.matriculaCrm ? ` (nº ${firma.matriculaCrm})` : ''}.`
              : `Subida por ${firma.por ?? '—'}${firma.en ? ` el ${fechaHora(firma.en)}` : ''}.`}
            {' '}Saldrá sobre «El interesado».
          </p>
        </>
      ) : (
        <div className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
          {firma === null
            ? 'Este alumno no tiene firma. Súbela para que salga en el diploma, sobre «El interesado».'
            : 'No se pudo comprobar si tiene firma. Puedes subirla igualmente.'}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void subir(e.target.files?.[0])} />
        <Button type="button" size="sm" variant={firma ? 'outline' : 'default'} onClick={() => input.current?.click()} disabled={subiendo} aria-busy={subiendo}>
          <UploadSimple size={14} className="mr-1.5" /> {subiendo ? 'Subiendo…' : firma ? 'Cambiar firma' : 'Subir firma'}
        </Button>
        <span className="text-[11px] text-muted-foreground">PNG, JPG o WEBP. Se quita el fondo y se recorta al trazo.</span>
      </div>
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </fieldset>
  );
}

/** Lo que dice una fila sin diploma sobre su programa, en una línea (Aprobados sin diploma). */
const lineaPrograma = (p: ProgramaDelCrm | null | undefined) => {
  if (!p?.programa) return 'sin programa del CRM';
  if (p.editado) return `programa editado a mano · ${resumenPrograma(p.programa)}`;
  if (p.elegida) return `formación elegida a mano · ${resumenPrograma(p.programa)}`;
  return resumenPrograma(p.programa);
};

/** ¿Lo emitió este CRM? Un Certifex/CRM anterior no manda la marca: se da por hecho que sí. */
const delCrm = (d: Pick<Diploma, 'emitidoEnCrm'>) => d.emitidoEnCrm !== false;
const COMPROBANDO_REVERTIR = 'Comprobando si Certifex permite revertir…';

const NO_SALIO: Record<string, string> = {
  correo_apagado: 'el correo está apagado en el servidor de Certifex',
  sin_correo: 'el alumno no tiene correo en Certifex',
  error: 'falló el envío',
};

/** «Enviado el 05/11/2026 a las 19:28» (hora de Madrid). */
const elDiaALas = (iso: string) => {
  const [dia, hora] = fechaHoraMadrid(iso).split(' ');
  return dia ? `el ${dia} a las ${hora}` : '';
};

/**
 * «Aviso al alumno» (Diego, 05/11/2026: salía el correo de quien APROBÓ y parecía el
 * destinatario). Ahora: qué pasó y cuándo (hora de Madrid), A QUIÉN se manda —el correo
 * del alumno— y, pequeño, quién lo aprobó; con «Ver envío» a la ficha (Brevo).
 */
function EstadoAviso({ d, verEnvio }: { d: Diploma; verEnvio?: () => void }) {
  const a = d.aviso;
  const ver = verEnvio && (
    <button type="button" onClick={verEnvio} className="mt-0.5 text-[11px] font-medium text-primary underline-offset-2 hover:underline">
      Ver envío
    </button>
  );
  const destino = d.titularEmail ? <div className="max-w-[220px] truncate text-xs" title={d.titularEmail}>a {d.titularEmail}</div> : null;
  const aprobado = a && (
    <div className="max-w-[220px] truncate text-[11px] text-muted-foreground" title={a.por}>aprobado por {a.porNombre || a.por.replace(/\s*\(CRM\b[^)]*\)\s*$/i, '')}</div>
  );
  if (!a && !delCrm(d)) {
    return (
      <div>
        <StatusDot tono="neutral" title={`Lo emitió ${d.emitidaPor || 'alguien'} fuera del CRM: nadie del CRM tiene que avisar. Si hace falta, «Reenviar».`}>
          Emitido fuera del CRM
        </StatusDot>
        {ver}
      </div>
    );
  }
  if (!a) {
    return (
      <div>
        <StatusDot tono="warning">Pendiente de aviso</StatusDot>
        <div className="text-[11px] text-muted-foreground">Aún no se ha enviado{d.titularEmail ? ` a ${d.titularEmail}` : ''}</div>
        {ver}
      </div>
    );
  }
  if (a.resultado === 'enviado') {
    return <div><StatusDot tono="success">Enviado {elDiaALas(a.en)}</StatusDot>{destino}{aprobado}{ver}</div>;
  }
  return (
    <div>
      <StatusDot tono={a.resultado === 'correo_apagado' ? 'warning' : 'danger'}>No salió {elDiaALas(a.en)}</StatusDot>
      <div className="text-[11px]">Motivo: {NO_SALIO[a.resultado] || a.resultado}</div>
      {destino}{aprobado}{ver}
    </div>
  );
}

function IconoAccion({ etiqueta, onClick, children, disabled, peligro }: {
  etiqueta: string; onClick: () => void; children: React.ReactNode; disabled?: boolean; peligro?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors',
        'hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50',
        peligro && 'hover:text-destructive',
      )}
    >
      {children}
    </button>
  );
}

function Casilla({ id, etiqueta, marcada, alCambiar }: { id: string; etiqueta: string; marcada: boolean; alCambiar: () => void }) {
  return <input id={id} type="checkbox" aria-label={etiqueta} checked={marcada} onChange={alCambiar} className="h-4 w-4 accent-[hsl(var(--primary))]" />;
}

/** Lo demás (`data-recorrido`, #954) pasa tal cual a la celda. */
const Th = ({ children, className, ...resto }: React.ThHTMLAttributes<HTMLTableCellElement> & { 'data-recorrido'?: string }) => (
  <th className={cn('px-2 py-2 text-left font-medium', className)} {...resto}>{children}</th>
);

function Esqueleto() {
  return <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-11 animate-pulse rounded-md bg-muted" />)}</div>;
}

/**
 * Una tabla ancha: si no cabe, se desliza a los lados dentro de su caja (la página no se
 * ensancha). Se dice cuando de verdad no cabe, a cualquier ancho —a 1280 px, con el menú
 * abierto, Pendientes tampoco cabía y no se avisaba—, y la barra queda a la vista. Es el
 * patrón de Monitask (CRM#1141).
 *
 * Y la columna de acciones va fija a la derecha (ACCIONES_TH, accionesTd): con la tabla
 * sin deslizar, «Aprobar y emitir», «Rechazar» y «Editar» se ven igual; antes se cortaban
 * por la derecha (QA del 25/11/2026). Lo que se desliza son las demás columnas.
 */
function TablaDesplazable({ children, className }: { children: React.ReactNode; className?: string }) {
  const caja = useRef<HTMLDivElement>(null);
  const [noCabe, setNoCabe] = useState(false);
  useEffect(() => {
    const el = caja.current;
    if (!el) return undefined;
    const medir = () => setNoCabe(el.scrollWidth > el.clientWidth + 1);
    medir();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      {noCabe && (
        <p className="flex items-center gap-1 px-4 pt-2 text-[11px] text-muted-foreground" aria-hidden="true" data-testid="aviso-desliza">
          Desliza la tabla a los lados para ver todas las columnas →
        </p>
      )}
      <div ref={caja} className={cn('overflow-x-auto pb-1 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]', className)} tabIndex={0} role="region" aria-label="Tabla desplazable">
        {children}
      </div>
    </>
  );
}

/**
 * La cabecera de la columna de acciones, fija a la derecha y opaca (lo que se desliza pasa por debajo).
 * Solo desde 640 px (#1201): en el móvil, las acciones de Emitidos miden más que la pantalla y,
 * fijas, tapaban la fila entera, casilla incluida (no se podía elegir nada para enviar en lote).
 */
const ACCIONES_TH = 'sm:sticky sm:right-0 sm:z-[1] sm:border-l border-border bg-card bg-gradient-to-r from-muted/40 to-muted/40';
/** Su celda: opaca, con el color de la fila (elegida o al pasar por encima; el `tr` lleva `group`). */
function accionesTd(elegida = false) {
  return cn('sm:sticky sm:right-0 sm:z-[1] sm:border-l border-border bg-card',
    elegida ? 'bg-gradient-to-r from-primary/5 to-primary/5' : 'group-hover:bg-gradient-to-r group-hover:from-muted/40 group-hover:to-muted/40');
}

/** «hace 3 h», «hace 2 días». */
function hace(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return 'hace menos de una hora';
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

/**
 * La salud del enlace con cada Moodle: el plugin manda un latido diario desde su tarea
 * programada, que solo corre si el cron de Moodle funciona. Sin latido, los avisos del
 * plugin («ha terminado», la solicitud) se quedan en la cola de Moodle. Los campus sin
 * Moodle no salen; con un Certifex que no manda `salud`, no sale nada.
 */
function SaludCampus({ campus }: { campus: CampusCertifex[] | null }) {
  const conSalud = (campus ?? []).filter((c) => c.salud && c.salud.cron !== 'sin_moodle');
  if (!conSalud.length) return null;
  const mal = conSalud.filter((c) => c.salud!.cron === 'sin_latido' || c.salud!.cron === 'nunca');
  const bien = conSalud.filter((c) => c.salud!.cron === 'ok');
  return (
    <div className="space-y-2">
      {mal.map((c) => (
        <div key={c.codigo} role="status" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground">
          <Warning size={16} weight="bold" className="mt-0.5 flex-none" />
          <span>
            El cron del campus <strong>{c.nombre || c.codigo}</strong>{' '}
            {c.salud!.cron === 'nunca' || !c.salud!.latidoEn
              ? 'no ha dado señales nunca'
              : <>no da señales desde el {fechaHora(c.salud!.latidoEn)}</>}
            : los avisos de Moodle pueden no llegar.
            {c.salud!.cron === 'nunca' && ' (Plugin anterior a la 2.7.0, o el cron de Moodle no ha corrido.)'}
          </span>
        </div>
      ))}
      {bien.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {bien.map((c) => (
            <span key={c.codigo} title={[hace(c.salud!.latidoEn) ? `Último latido ${hace(c.salud!.latidoEn)}` : null, c.salud!.plugin ? `plugin ${c.salud!.plugin}` : null, c.salud!.moodle ? `Moodle ${c.salud!.moodle}` : null].filter(Boolean).join(' · ')}>
              <Etiqueta tono="success">{c.nombre || c.codigo} · Moodle al día</Etiqueta>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── página

/**
 * `soloLectura` (#223): para quien tiene «Diplomas (Certifex) · Ver» sin ser admin.
 * Ve lo mismo —sus campus, los contadores, las cinco pestañas, el PDF digital—, pero
 * sin ningún botón que cambie nada: ni aprobar, emitir, rechazar, editar, poner el DNI,
 * enviar, corregir, revocar ni «Nuevo diploma». El servidor tampoco se lo deja.
 *
 * `soloEmitir` (Diego, 22/10/2026: «que Dayana pueda emitir, no la dejan; puede
 * hacerlo»): para quien tiene «Diplomas (Certifex) · Emitir» sin ser admin. Hace el
 * recorrido de emitir —editar, poner el DNI, «Nuevo diploma», aprobar y emitir,
 * reintentar y enviar el diploma al alumno—, siempre en sus campus. Lo que sigue siendo
 * de administración no le sale: rechazar, el aviso de rechazo, corregir, revocar, la
 * firma, sincronizar el temario del catálogo y el A3 de imprenta.
 */
export default function CertifexDiplomasPage({ soloLectura = false, soloEmitir = false, puedeRevertir = false }: {
  soloLectura?: boolean; soloEmitir?: boolean;
  /** #351: quien tiene «Diplomas (Certifex) · Revertir diplomas». */
  puedeRevertir?: boolean;
} = {}) {
  // Administración: todo. Con `soloEmitir`, solo lo de emitir; con `soloLectura`, nada.
  const administra = !soloLectura && !soloEmitir;
  const [params, setParams] = useSearchParams();
  // «emitidos» es el nombre que se ve: también vale en la URL (la clave sigue siendo `enviados`).
  const pestanaUrl = params.get('pestana') === 'emitidos' ? 'enviados' : params.get('pestana');
  const pestana: PestanaDiplomas = (PESTANAS.find((p) => p.clave === pestanaUrl)?.clave) ?? 'pendientes';
  const irA = (p: PestanaDiplomas) => setParams(p === 'pendientes' ? {} : { pestana: p }, { replace: true });

  const [conexion, setConexion] = useState<ConexionCertifex | null>(null);
  // No se pudo PREGUNTAR (500, red, 403): no es lo mismo que «no está configurado».
  const [errorEstado, setErrorEstado] = useState<string | null>(null);
  const [comprobar, setComprobar] = useState(0);
  const [campus, setCampus] = useState<CampusCertifex[] | null>(null);
  const [centro, setCentro] = useState('');
  // El campus elegido arriba manda al abrir (Diego, 10/12/2026: en Academia IA salía
  // «todo Psiko Aprende», porque el panel abría con «Todos los campus»). Solo una vez:
  // después, el filtro es de quien lo usa. Con «Todos» o una empresa, todos.
  const proyectoCtx = useProjectContextOpcional() as { activeProject?: { id?: number | null } | null; projects?: { id: number; nombre?: string; slug?: string }[]; isAllProjects?: boolean } | null;
  const centroInicialPuesto = useRef(false);
  useEffect(() => {
    if (centroInicialPuesto.current || !campus?.length) return;
    centroInicialPuesto.current = true;
    if (!proyectoCtx || proyectoCtx.isAllProjects || !proyectoCtx.activeProject?.id) return;
    const c = centroDelProyecto(campus, proyectoCtx.activeProject.id, proyectoCtx.projects ?? []);
    if (c) setCentro(c.codigo);
  }, [campus, proyectoCtx]);
  // «Nuevo diploma» (Diego, 10/12/2026: «salen todos los campus»): con un campus elegido
  // arriba, solo ese. Con «Todos» o una empresa, todos los que ve quien lo crea.
  const campusDelNuevo = (lista: CampusCertifex[]) => {
    if (!proyectoCtx || proyectoCtx.isAllProjects || !proyectoCtx.activeProject?.id) return lista;
    const c = centroDelProyecto(lista, proyectoCtx.activeProject.id, proyectoCtx.projects ?? []);
    return c ? [c] : lista;
  };
  const [cursos, setCursos] = useState<CursoCertifex[]>([]);
  const [curso, setCurso] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  // `?buscar=` lo trae el buscador (Ctrl K, #591): la pestaña sale ya filtrada por ese alumno.
  const [buscar, setBuscar] = useState(() => params.get('buscar') ?? '');
  const [q, setQ] = useState(() => (params.get('buscar') ?? '').trim());
  const [filtroAviso, setFiltroAviso] = useState<FiltroAviso | ''>('');
  const [pagina, setPagina] = useState(1);
  const [recarga, setRecarga] = useState(0);

  const [resumen, setResumen] = useState<ResumenDiplomas | null>(null);
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [terminados, setTerminados] = useState<Terminado[]>([]);
  const [diplomas, setDiplomas] = useState<Diploma[]>([]);
  const [despues, setDespues] = useState<{ porAvisar: Solicitud[]; sinEmitir: Solicitud[] }>({ porAvisar: [], sinEmitir: [] });
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [elegidasAviso, setElegidasAviso] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<Dialogo>(null);
  // #954: «He revisado el temario», en el diálogo de emitir. Cada vez que se abre, sin marcar.
  const [temarioRevisado, setTemarioRevisado] = useState(false);
  useEffect(() => { setTemarioRevisado(false); }, [dialogo]);
  const [trabajando, setTrabajando] = useState(false);
  const [lote, setLote] = useState<{ hechas: number; total: number } | null>(null);
  const [fallos, setFallos] = useState<Fallo[]>([]);
  // En un lote con fallos, lo que SÍ se emitió, con su número: el aviso cuenta cada una (Certifex#96).
  const [hechos, setHechos] = useState<{ quien: string; nexpediente: string }[]>([]);
  // Emitidos sin programa del CRM (con lo de Moodle): no es un fallo, pero se dice.
  const [notas, setNotas] = useState<Fallo[]>([]);
  // #1611: lo que Certifex no volvió a mandar porque el alumno ya lo tenía: no es un fallo, se dice aparte.
  const [yaLoTenian, setYaLoTenian] = useState<Fallo[]>([]);
  const [correoApagado, setCorreoApagado] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [visor, setVisor] = useState<{ d: Pick<Diploma, 'nexpediente' | 'alumno' | 'titulacion' | 'centro' | 'aviso' | 'diplomaUrl' | 'imprenta'>; enviable: boolean } | null>(null);
  // La ficha de un diploma tiene su propia dirección (05/11/2026): `?pestana=emitidos&exp=…`
  // la abre directamente, con sus «Envíos», para pasar el enlace a quien lo necesite.
  const expUrl = params.get('exp')?.trim().toUpperCase() || null;
  const conExp = (exp: string | null) => setParams((prev) => {
    const n = new URLSearchParams(prev);
    if (exp) n.set('exp', exp); else n.delete('exp');
    return n;
  }, { replace: true });
  const abrirFicha = (d: NonNullable<typeof visor>['d'], enviable: boolean) => { setVisor({ d, enviable }); conExp(d.nexpediente); };
  const cerrarFicha = () => { setVisor(null); conExp(null); };
  useEffect(() => {
    if (!expUrl || visor?.d.nexpediente === expUrl) return;
    let vivo = true;
    Promise.resolve()
      .then(() => diplomasApi.diplomas({ estado: 'todos', q: expUrl, pagina: 1, tam: 5 }))
      .then((r) => {
        const d = r?.data?.filas?.find((x) => x.nexpediente === expUrl);
        if (!vivo) return;
        // #351: un número revertido está anulado: ni su PDF ni su envío valen. Se dice.
        if (d?.anulada) {
          const a = d.anulacion;
          toast({
            title: `${expUrl} está anulado (revertido)`,
            description: `${a?.por ? `Lo revirtió ${a.por}` : 'Se revirtió'}${a?.en ? ` el ${fecha(a.en)}` : ''}${a?.motivo ? `: ${a.motivo}` : ''}. ${textoReemision(a)}`,
          });
          conExp(null);
          return;
        }
        if (d) setVisor({ d, enviable: !soloLectura && !d.revocada && !d.anulada && !d.aviso && delCrm(d) });
        else toast({ title: 'No se encontró ese diploma', description: `${expUrl} no existe o no es de tus campus.`, variant: 'destructive' });
      })
      .catch((e) => { if (vivo) toast({ title: 'No se pudo abrir el diploma', description: (e as Error).message, variant: 'destructive' }); });
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expUrl]);
  // Tras corregir, el PDF cambia: se pide otra vez sin caché.
  const [versiones, setVersiones] = useState<Record<string, number>>({});
  // «Editar»: revisar los datos de una solicitud antes de aprobarla.
  const [editando, setEditando] = useState<Solicitud | null>(null);
  const [totalRevertidos, setTotalRevertidos] = useState<number | null>(null);
  // #351: con un Certifex que aún no revierte (sin su 0045) no hay «Revertidos»: la pestaña no sale.
  const [sinRevertidos, setSinRevertidos] = useState(false);
  const [mirarRevertidos, setMirarRevertidos] = useState(0);
  // «Nuevo diploma» (19/10): desde cero, eligiendo cliente y formación.
  const [creandoNuevo, setCreandoNuevo] = useState(false);
  // «Pasar a pendientes» (22/10/2026): la matrícula que se está pidiendo, para su botón.
  const [pidiendo, setPidiendo] = useState<number | null>(null);
  // #629: a quien no ha terminado (sin nota o con calificadas < 100 %) se le pasa solo tras confirmar.
  const [confirmarPedir, setConfirmarPedir] = useState<{ c: Terminado; mensaje: string } | null>(null);
  // El error del servidor en un diálogo con texto (rechazar, revocar, corregir): el
  // diálogo sigue abierto y no pierde lo escrito.
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  // Los avisos de abajo a la derecha: con alguno a la vista, la barra fija sube.
  const { toasts, addListener } = useToast();
  useEffect(() => addListener(), [addListener]);

  const recargar = () => setRecarga((n) => n + 1);
  // Subir la firma en «Revisar datos» la guarda en el momento: al cerrar, se recarga.
  const firmaCambiada = useRef(false);
  const abrir = (d: Dialogo) => { setErrorDialogo(null); setDialogo(d); };

  // ── carga ───────────────────────────────────────────────────────
  useEffect(() => {
    let vivo = true;
    setErrorEstado(null);
    (async () => {
      try {
        const e = await emisionesApi.estado();
        if (!vivo) return;
        setConexion(e.data);
        if (e.data.conectado) {
          const c = await emisionesApi.centros().catch(() => null);
          if (vivo) setCampus(c?.data ?? null);
        }
      } catch (e) {
        if (vivo) { setConexion(null); setErrorEstado((e as Error).message || 'Sin respuesta del servidor'); }
      }
    })();
    return () => { vivo = false; };
  }, [comprobar]);

  // #351: ¿se puede revertir ya? Mientras el Certifex conectado no lo permita (su 0045), el
  // botón sale desactivado con el motivo; nunca un error a medias. null = sí se puede.
  const [motivoSinRevertir, setMotivoSinRevertir] = useState<string | null>(COMPROBANDO_REVERTIR);
  useEffect(() => {
    // #351: «Revertir» va con su propio permiso (`diplomas.revertir`), no con el de emitir: quien
    // lo tiene lo ve aunque el resto de la pantalla sea de solo lectura (12.ª auditoría).
    if (!puedeRevertir) return;
    // Solo cuando se SABE que no está conectado; mientras carga, «Comprobando…».
    if (conexion && !conexion.conectado) { setMotivoSinRevertir('Certifex no está conectado.'); return; }
    if (!conexion?.conectado) { setMotivoSinRevertir(COMPROBANDO_REVERTIR); return; }
    let vivo = true;
    setMotivoSinRevertir(COMPROBANDO_REVERTIR);
    diplomasApi.revertirDisponible()
      .then((r) => { if (vivo) setMotivoSinRevertir(r.data.disponible ? null : (r.data.motivo || 'Certifex todavía no permite revertir diplomas.')); })
      .catch((e) => { if (vivo) setMotivoSinRevertir(`No se pudo comprobar si Certifex permite revertir: ${(e as Error).message}`); });
    return () => { vivo = false; };
  }, [puedeRevertir, conexion, recarga]);

  /** El nombre del campus, si Certifex lo da; si no, su código. */
  const nombreCampus = useMemo(() => {
    const m = new Map((campus ?? []).map((c) => [c.codigo, c.nombre || c.codigo]));
    return (codigo: string) => m.get(codigo) ?? codigo;
  }, [campus]);

  useEffect(() => {
    setCurso('');
    setCursos([]);
    if (!centro) return;
    emisionesApi.cursos(centro).then((r) => setCursos(r.data)).catch(() => setCursos([]));
  }, [centro]);

  useEffect(() => {
    const t = setTimeout(() => setQ(buscar.trim()), 300);
    return () => clearTimeout(t);
  }, [buscar]);

  // Cambiar de pestaña o de filtro vuelve a la primera página y suelta la selección.
  useEffect(() => { setPagina(1); }, [pestana, centro, curso, q, desde, hasta, filtroAviso]);
  useEffect(() => { setElegidas(new Set()); setElegidasAviso(new Set()); }, [pestana, centro, curso, q, desde, hasta, filtroAviso, pagina, recarga]);

  const filtros = useMemo(() => ({
    centro: centro || undefined,
    curso: curso ? Number(curso) : undefined,
    q: q || undefined,
    desde: desde || undefined,
    hasta: hasta || undefined,
  }), [centro, curso, q, desde, hasta]);

  useEffect(() => {
    if (!conexion?.conectado) return;
    diplomasApi.resumen(centro || undefined).then((r) => setResumen(r.data)).catch(() => setResumen(null));
  }, [conexion?.conectado, centro, recarga]);

  useEffect(() => {
    if (!conexion?.conectado) return;
    // #351: cuántos revertidos (aparte del resumen, cuya forma no cambia). Si Certifex aún no
    // los conoce, la pestaña sale sin número.
    // Dentro de la promesa: si el contador falla (o no está), la pantalla sigue igual.
    // `vivo`: una respuesta que llega tarde (de otro campus, o de una vuelta anterior) no pisa la
    // de ahora.
    let vivo = true;
    Promise.resolve()
      .then(() => diplomasApi.diplomas({ estado: 'anulados', centro: centro || undefined, pagina: 1, tam: 1 }))
      .then((r) => { if (vivo) { setSinRevertidos(r?.data?.sinRevertir === true); setTotalRevertidos(Number(r?.data?.total ?? 0)); } })
      // Si no se pudo saber, la pestaña se enseña (sin número): ocultarla es solo para cuando
      // Certifex DICE que aún no revierte. (Y si no revierte, al abrirla sale vacía, sin error.)
      .catch(() => { if (vivo) { setSinRevertidos(false); setTotalRevertidos(null); } });
    return () => { vivo = false; };
  }, [conexion?.conectado, centro, recarga, mirarRevertidos]);

  // #351: sin «Revertidos» (Certifex aún no revierte), se vuelve a mirar cada 30 s: desplegado
  // Certifex, la pestaña sale sola, sin recargar la página.
  useEffect(() => {
    if (!sinRevertidos) return;
    const t = setTimeout(() => setMirarRevertidos((n) => n + 1), 30_000);
    return () => clearTimeout(t);
  }, [sinRevertidos, mirarRevertidos]);

  useEffect(() => {
    if (!conexion?.conectado) return;
    let vivo = true;
    setCargando(true);
    setError(null);
    (async () => {
      try {
        if (pestana === 'pendientes') {
          const [s, d] = await Promise.all([
            diplomasApi.solicitudes({ ...filtros, estado: 'pendiente', pagina, tam: TAM }),
            diplomasApi.porAvisar({ centro: filtros.centro, q: filtros.q }),
          ]);
          if (!vivo) return;
          setSolicitudes(s.data.filas);
          setTotal(s.data.total);
          // «Por avisar» y «sin diploma» no vienen paginados: la formación y las fechas se
          // aplican aquí con la misma regla que el servidor (fecha de la solicitud).
          const pasa = (c: Solicitud) => {
            if (filtros.curso !== undefined && c.curso.ref !== filtros.curso) return false;
            const dia = c.solicitud?.en ? new Date(c.solicitud.en).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) : null;
            if (filtros.desde && (!dia || dia < filtros.desde)) return false;
            if (filtros.hasta && (!dia || dia > filtros.hasta)) return false;
            return true;
          };
          setDespues({ porAvisar: d.data.porAvisar.filter(pasa), sinEmitir: d.data.sinEmitir.filter(pasa) });
        } else if (pestana === 'terminados') {
          // Sin fechas: Certifex no dice cuándo terminó cada uno.
          const t = await diplomasApi.terminados({ centro: filtros.centro, curso: filtros.curso, q: filtros.q, pagina, tam: TAM });
          if (!vivo) return;
          setTerminados(t.data.filas);
          setTotal(t.data.total);
        } else if (pestana === 'rechazados') {
          const s = await diplomasApi.solicitudes({ ...filtros, estado: 'rechazada', pagina, tam: TAM });
          if (!vivo) return;
          setSolicitudes(s.data.filas);
          setTotal(s.data.total);
        } else {
          const d = await diplomasApi.diplomas({
            ...filtros,
            estado: pestana === 'enviados' ? 'vigentes' : pestana === 'revertidos' ? 'anulados' : 'revocados',
            aviso: pestana === 'enviados' && filtroAviso ? filtroAviso : undefined,
            pagina,
            tam: TAM,
          });
          if (!vivo) return;
          setDiplomas(d.data.filas);
          setTotal(d.data.total);
        }
      } catch (e) {
        if (vivo) setError((e as Error).message);
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => { vivo = false; };
  }, [conexion?.conectado, pestana, filtros, filtroAviso, pagina, recarga]);

  // ── derivados ───────────────────────────────────────────────────
  const nombres = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of [...solicitudes, ...despues.porAvisar, ...despues.sinEmitir]) {
      m.set(c.matriculaId, c.solicitud?.nombre || c.titular.nombre || c.titular.email || `Matrícula #${c.matriculaId}`);
    }
    return m;
  }, [solicitudes, despues]);
  const nombre = (id: number | null) => (id != null && nombres.get(id)) || `Matrícula #${id}`;
  /**
   * #351, prevención: de un lote a emitir, las que saldrían sin el temario oficial de la
   * formación. Con matrícula de Moodle, «Con lo de Moodle»: sin programa del CRM, o con sus
   * horas pero sin módulos (Certifex pone entonces las actividades del curso de Moodle, lo
   * de «tiene los módulos malos»). Creadas desde el CRM, sin programa o sin módulos no
   * llevan temario.
   *
   * Aparte, las que NO se emitirán: con datos revisados a mano («Editar»: formación,
   * programa o correo del CRM) y aun así sin programa, el servidor no las emite (ver
   * `prepararEmision` en certifex.emision.js, «tiene datos revisados a mano y con ellos no
   * sale el programa»). Decir de ellas «saldrá sin el temario» sería falso.
   * Solo las que se sabe: sin el dato del programa (no se pudo mirar), no se dice nada.
   */
  const avisosDeTemario = (ids: number[]) => {
    const porId = new Map([...solicitudes, ...despues.sinEmitir].map((c) => [c.matriculaId, c]));
    const noSeEmitiran: Solicitud[] = [];
    const sinTemario: Solicitud[] = [];
    for (const id of ids) {
      const c = porId.get(id);
      if (!c || c.programaCrm === undefined) continue;
      const p = c.programaCrm?.programa;
      if (!p && c.edicion) noSeEmitiran.push(c);
      else if (!p || p.modulos.length === 0) sinTemario.push(c);
    }
    return { noSeEmitiran, sinTemario };
  };
  /** #954: las filas de un lote a emitir, para enseñar su temario (Pendientes y Aprobados sin diploma). */
  const filasDe = (ids: number[]) => {
    const porId = new Map([...solicitudes, ...despues.sinEmitir].map((c) => [c.matriculaId, c]));
    return ids.map((id) => porId.get(id)).filter((c): c is Solicitud => !!c);
  };
  const nombreDe = (exp: string | null) => {
    const d = diplomas.find((x) => x.nexpediente === exp) ?? despues.porAvisar.find((c) => c.nexpediente === exp)?.diploma;
    return d ? `${d.alumno} (${exp})` : exp ?? 'Diploma';
  };
  const paginas = Math.max(1, Math.ceil(total / TAM));
  const filasClave = pestana === 'enviados' || pestana === 'revocados'
    ? diplomas.map((d) => d.nexpediente)
    : solicitudes.map((s) => String(s.matriculaId));
  const todas = filasClave.length > 0 && filasClave.every((k) => elegidas.has(k));
  const alternar = (setter: typeof setElegidas, k: string) => setter((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k); else n.add(k);
    return n;
  });
  // El DNI es obligatorio para emitir (Diego, 20/10): lo que no lo tiene no entra en un lote.
  // Lo que espera al alumno (#791) tampoco: se puede elegir para rechazar, pero no se emite.
  const elegidasPendientes = pestana === 'pendientes' ? solicitudes.filter((c) => elegidas.has(String(c.matriculaId))) : [];
  const elegidasEsperando = elegidasPendientes.filter(esperaAlAlumno);
  const fueraPorConfirmacion: FueraPorConfirmacion = {
    alumno: elegidasEsperando.filter((c) => c.confirmacion?.estado === 'pendiente').length,
    sinPasar: elegidasEsperando.filter((c) => c.confirmacion?.estado !== 'pendiente').length,
  };
  const elegidasEmitibles = elegidasPendientes.filter((c) => !esperaAlAlumno(c));
  const elegidasConDni = elegidasEmitibles.filter(tieneDni).map((c) => c.matriculaId);
  const elegidasSinDni = elegidasEmitibles.length - elegidasConDni.length;
  // #954: con DNI, pero sin el temario revisado, tampoco: se quedan fuera, y se dice.
  const elegidasListas = elegidasEmitibles.filter((c) => tieneDni(c) && temarioValidado(c)).map((c) => c.matriculaId);
  const elegidasSinTemario = elegidasConDni.length - elegidasListas.length;
  const sinEmitirConDni = despues.sinEmitir.filter(tieneDni);
  const sinEmitirSinDni = despues.sinEmitir.length - sinEmitirConDni.length;
  const conFechas = pestana !== 'terminados';
  const hayFiltros = !!(centro || curso || (conFechas && (desde || hasta)) || buscar || filtroAviso);
  const contar = (p: PestanaDiplomas) => {
    if (!resumen) return undefined;
    if (p === 'pendientes') return resumen.pendientes + resumen.porAvisar + resumen.sinEmitir;
    if (p === 'terminados') return resumen.terminados;
    if (p === 'enviados') return resumen.vigentes;
    if (p === 'rechazados') return resumen.rechazadas;
    if (p === 'revertidos') return totalRevertidos ?? undefined;
    return resumen.revocados;
  };

  // ── acciones ────────────────────────────────────────────────────
  async function ejecutar(fn: () => Promise<void>, titulo: string) {
    setTrabajando(true);
    setFallos([]);
    setHechos([]);
    setNotas([]);
    setYaLoTenian([]);
    try { await fn(); } catch (e) { toast({ title: titulo, description: (e as Error).message, variant: 'destructive' }); }
    finally { setTrabajando(false); setLote(null); recargar(); }
  }

  /**
   * Lo que se escribe en un diálogo (motivo, nombre corregido): si el servidor dice que
   * no, el diálogo sigue abierto, con su texto y el mensaje tal cual. Solo se cierra al
   * salir bien.
   */
  async function ejecutarEnDialogo(fn: () => Promise<void>) {
    setTrabajando(true);
    setErrorDialogo(null);
    setFallos([]);
    setHechos([]);
    setNotas([]);
    setYaLoTenian([]);
    try {
      await fn();
      setDialogo(null);
      recargar();
    } catch (e) {
      setErrorDialogo((e as Error).message || 'No se pudo completar');
    } finally {
      setTrabajando(false);
    }
  }

  const emitidasDe = (res: ResultadoAprobarEmitir[]) => res
    .filter((r) => r.ok && r.nexpediente)
    .map((r) => ({ quien: nombre(r.matriculaId), nexpediente: r.nexpediente! }));

  const anotarPrograma = (res: ResultadoAprobarEmitir[]) => setNotas(res
    .filter((r) => r.ok && r.sinPrograma)
    .map((r) => ({ quien: nombre(r.matriculaId), error: r.sinPrograma! })));

  const aprobarEmitir = (ids: number[]) => ejecutar(async () => {
    setLote({ hechas: 0, total: ids.length });
    const res = await enTandas(ids, TANDA_EMITIR, async (l) => (await diplomasApi.aprobarEmitir(l)).data.resultados,
      (h) => setLote({ hechas: h, total: ids.length }));
    anotarPrograma(res);
    const ok = res.filter((r) => r.ok).length;
    setFallos(res.filter((r) => !r.ok).map((r) => ({ quien: nombre(r.matriculaId), error: r.error ?? 'Error' })));
    setHechos(emitidasDe(res));
    toast({
      title: `${ok} ${ok === 1 ? 'diploma emitido' : 'diplomas emitidos'}`,
      description: (ok ? 'Quedan pendientes de aviso: revisa el PDF y envíalo al alumno.' : 'Ninguno se ha podido emitir: el motivo, en pantalla.') + avisoSinDni(res),
      variant: ok ? undefined : 'destructive',
    });
  }, 'No se pudo aprobar y emitir');

  const emitir = (ids: number[]) => ejecutar(async () => {
    setLote({ hechas: 0, total: ids.length });
    const res = await enTandas(ids, TANDA_EMITIR, async (l) => (await diplomasApi.emitir(l)).data.resultados,
      (h) => setLote({ hechas: h, total: ids.length }));
    anotarPrograma(res);
    const ok = res.filter((r) => r.ok).length;
    setFallos(res.filter((r) => !r.ok).map((r) => ({ quien: nombre(r.matriculaId), error: r.error ?? 'Error' })));
    setHechos(emitidasDe(res));
    toast(ok
      ? { title: `${ok} ${ok === 1 ? 'diploma emitido' : 'diplomas emitidos'}`, description: (res.length > ok ? `Quedan pendientes de aviso. ${res.length - ok} sin emitir: el motivo, en pantalla.` : 'Quedan pendientes de aviso.') + avisoSinDni(res) }
      : { title: 'No se ha emitido ninguno', description: `El motivo de cada uno, en pantalla.${avisoSinDni(res)}`, variant: 'destructive' });
  }, 'No se pudo emitir');

  const rechazar = (ids: number[], motivo: string) => ejecutarEnDialogo(async () => {
    const r = await diplomasApi.rechazar(ids, motivo);
    const malas = r.data.resultados.filter((x) => !x.ok);
    setFallos(malas.map((m) => ({ quien: nombre(m.matriculaId), error: m.error ?? 'Error' })));
    const n = r.data.resultados.length - malas.length;
    toast({ title: `${n} ${n === 1 ? 'solicitud rechazada' : 'solicitudes rechazadas'}`, description: 'El alumno no recibe nada hasta que apruebes el aviso de rechazo.' });
  });

  /**
   * «Enviar al alumno» / «Reenviar» de uno (o de los de «Por avisar»). #1611: sin `reenviar`,
   * Certifex no manda lo que el alumno ya tenía y lo devuelve con `omitido`; eso se dice aparte
   * («ya se le había enviado»), no como fallo.
   */
  const enviarAvisos = (exps: string[], reenviar = false) => ejecutar(async () => {
    setLote({ hechas: 0, total: exps.length });
    let activo = true;
    const res = await enTandas(exps, TANDA_AVISOS, async (l) => {
      const r = await diplomasApi.avisos(l, { reenviar });
      // Si Certifex no aprobó ninguno (todos los tenían ya), no hay correo apagado que avisar.
      if (!r.data.correoActivo && r.data.resultados.some((x) => !yaLoTenia(x.omitido))) activo = false;
      return r.data.resultados;
    }, (h) => setLote({ hechas: h, total: exps.length }));
    const ya = res.filter((r) => yaLoTenia(r.omitido));
    const resto = res.filter((r) => !yaLoTenia(r.omitido));
    const enviados = resto.filter((r) => r.resultado === 'enviado').length;
    const malos = resto.filter((r) => r.resultado !== 'enviado' && r.resultado !== 'correo_apagado')
      .map((r) => ({ quien: nombreDe(r.nexpediente), error: r.error ?? (r.resultado ? `Aviso aprobado, pero ${ROTULO_AVISO[r.resultado]}` : 'Error') }));
    setCorreoApagado(!activo);
    setFallos(malos);
    setYaLoTenian(ya.map((r) => ({ quien: nombreDe(r.nexpediente), error: YA_LO_TENIA[r.omitido!] })));
    const resumen = resumenDelEnvio({ enviados, yaLoTenian: ya.map((r) => r.omitido!), sinEnviar: malos.length });
    toast(activo
      ? { title: resumen.title, description: resumen.description, variant: resumen.destructive ? 'destructive' : undefined }
      : { title: 'Aprobado, pero el correo está apagado', description: 'No ha salido ningún correo: el servidor de Certifex tiene el envío apagado.', variant: 'destructive' });
  }, 'No se pudo enviar');

  /**
   * #1201: «Enviar al alumno (n)» desde Emitidos. Por tandas de 10 al envío en lote del servidor,
   * que deja fuera (y dice por qué) lo que ya no toca. Si una tanda falla entera (Certifex no
   * responde), se apunta en las suyas y el lote sigue con la siguiente. Con el correo de Certifex
   * apagado se para ahí: aprobar más sin que salga ningún correo no sirve.
   */
  const enviarEnLote = (exps: string[]) => ejecutar(async () => {
    setLote({ hechas: 0, total: exps.length });
    const res: RespuestaAvisosLote['resultados'] = [];
    const fuera: Fallo[] = [];
    // #1611: lo que el alumno ya tenía (lo dijo Certifex, o el lote lo vio antes): va aparte.
    const ya: { quien: string; motivo: OmitidoPorCertifex }[] = [];
    let apagado = false;
    let hechas = 0;
    while (hechas < exps.length && !apagado) {
      const tanda = exps.slice(hechas, hechas + TANDA_ENVIO_LOTE);
      try {
        const r = (await diplomasApi.avisosLote(tanda)).data;
        res.push(...r.resultados);
        for (const o of r.omitidos) {
          if (yaLoTenia(o.motivo)) ya.push({ quien: nombreDe(o.nexpediente), motivo: o.motivo });
          else fuera.push({ quien: nombreDe(o.nexpediente), error: o.error });
        }
        if (r.correoActivo === false) apagado = true;
      } catch (e) {
        // Sin respuesta clara, «puede que algunos se hayan enviado» (`errorDeTanda`). Al acabar,
        // `ejecutar` recarga la lista sola: se ve lo que de verdad salió.
        const error = errorDeTanda(e);
        fuera.push(...tanda.map((n) => ({ quien: nombreDe(n), error })));
      }
      hechas += tanda.length;
      setLote({ hechas, total: exps.length });
    }
    const sinIntentar = exps.length - hechas;
    const enviados = res.filter((r) => r.resultado === 'enviado').length;
    const malos: Fallo[] = [
      ...res.filter((r) => r.resultado !== 'enviado' && r.resultado !== 'correo_apagado')
        .map((r) => ({ quien: nombreDe(r.nexpediente), error: r.error ?? (r.resultado ? `Aviso aprobado, pero ${ROTULO_AVISO[r.resultado]}` : 'Error') })),
      ...fuera,
      ...(sinIntentar ? [{ quien: `${sinIntentar} más`, error: 'Sin intentar: el correo de Certifex está apagado.', n: sinIntentar }] : []),
    ];
    setCorreoApagado(apagado);
    setFallos(malos);
    setYaLoTenian(ya.map((y) => ({ quien: y.quien, error: YA_LO_TENIA[y.motivo] })));
    const resumen = resumenDelEnvio({ enviados, yaLoTenian: ya.map((y) => y.motivo), sinEnviar: cuantos(malos) });
    toast(apagado
      ? { title: 'Aprobado, pero el correo está apagado', description: `No ha salido ningún correo: el servidor de Certifex tiene el envío apagado.${sinIntentar ? ` ${sinIntentar} no se han intentado.` : ''}`, variant: 'destructive' }
      : { title: resumen.title, description: resumen.description, variant: resumen.destructive ? 'destructive' : undefined });
  }, 'No se pudo enviar');

  const avisarRechazo = (ids: number[]) => ejecutar(async () => {
    const r = await diplomasApi.avisosRechazo(ids);
    setCorreoApagado(!r.data.correoActivo);
    const enviados = r.data.resultados.filter((x) => x.resultado === 'enviado').length;
    setFallos(r.data.resultados.filter((x) => !x.ok && x.resultado !== 'correo_apagado')
      .map((x) => ({ quien: nombre(x.matriculaId), error: x.error ?? (x.resultado ? `Aviso aprobado, pero ${ROTULO_AVISO[x.resultado] ?? x.resultado}` : 'Error') })));
    toast(r.data.correoActivo
      ? { title: `${enviados} ${enviados === 1 ? 'aviso de rechazo enviado' : 'avisos de rechazo enviados'}` }
      : { title: 'Aprobado, pero el correo está apagado', description: 'No ha salido ningún correo: el servidor de Certifex tiene el envío apagado.', variant: 'destructive' });
  }, 'No se pudo enviar el aviso');

  // #351: el número se anula y la fila vuelve a «Aprobados sin diploma» (al recargar).
  const revertir = (nexpediente: string, motivo: string) => ejecutarEnDialogo(async () => {
    const r = await diplomasApi.revertir(nexpediente, motivo);
    toast(r.data.aviso
      ? { title: 'Revertido, con un aviso', description: r.data.aviso, variant: 'destructive' }
      : {
        title: 'Diploma revertido',
        description: soloLectura
          ? `${nexpediente} queda anulado. Vuelve a «Aprobados sin diploma»: quien emite diplomas puede corregirlo con «Editar» y emitirlo; saldrá con otro número.`
          : `${nexpediente} queda anulado. Vuelve a «Aprobados sin diploma»: corrige lo que haga falta con «Editar» y emítelo; saldrá con otro número.`,
      });
  });

  const revocar = (d: Diploma, motivo: string) => ejecutarEnDialogo(async () => {
    await diplomasApi.revocar(d.nexpediente, motivo);
    toast({ title: 'Diploma revocado', description: `${d.nexpediente}: la verificación pública ya dice «revocado». No se ha avisado al alumno.` });
  });

  const corregir = (d: Diploma, campo: CampoCorregible, valor: string, motivo: string) => ejecutarEnDialogo(async () => {
    if (campo === 'titulacion') await diplomasApi.corregirTitulo(d.nexpediente, valor, motivo);
    else await diplomasApi.corregirNombre(d.nexpediente, valor, motivo);
    setVersiones((v) => ({ ...v, [d.nexpediente]: Date.now() }));
    toast({
      title: campo === 'titulacion' ? 'Título corregido' : 'Nombre corregido',
      description: d.aviso ? 'Mismo número y mismo QR. El alumno ya recibió el anterior: usa «Reenviar» si quieres mandarle el corregido.' : 'Mismo número y mismo QR. Revisa el PDF antes de enviarlo.',
    });
  });

  /**
   * «Pasar a pendientes» (Diego, 22/10/2026: «que se pueda pasar de sin emitir a
   * pendientes»): pide el diploma en Certifex sobre la matrícula de Moodle de quien terminó
   * sin pedirlo. Queda en «Por decidir», con el nombre de Moodle: se revisa con «Editar».
   */
  // `forzar` (#629): solo tras confirmar en la página que se pide sin terminar.
  async function pasarAPendientes(c: Terminado, forzar = false) {
    setPidiendo(c.matriculaId);
    try {
      const r = await diplomasApi.pedir({ matriculaId: c.matriculaId, centro: c.centro, cursoRef: c.curso.ref, ...(forzar ? { forzar: true } : {}) });
      toast({
        title: r.data.yaPedido ? 'Ya estaba en Pendientes' : 'Pasado a Pendientes',
        description: `${r.data.nombre} · ${r.data.curso}. Apruébalo y emítelo desde allí; revisa antes su nombre y su DNI con «Editar».`,
      });
      recargar();
    } catch (e) {
      // El servidor ve algo que la fila no (datos más nuevos): la misma confirmación.
      const err = e as Error & { data?: { code?: string } };
      if (!forzar && err.data?.code === 'SIN_TERMINAR') setConfirmarPedir({ c, mensaje: err.message });
      else toast({ title: 'No se ha pasado a Pendientes', description: err.message, variant: 'destructive' });
    } finally {
      setPidiendo(null);
    }
  }

  /** Antes de pedir: sin terminar (#629), primero la confirmación en la página. */
  function pedirAPendientes(c: Terminado) {
    const aviso = avisoSinTerminar(c);
    if (aviso) setConfirmarPedir({ c, mensaje: aviso });
    else void pasarAPendientes(c);
  }

  async function copiarEnlace(d: Diploma) {
    if (!d.verificarUrl) {
      toast({ title: 'Sin enlace público', description: 'Certifex no tiene una dirección que abra desde fuera: el enlace no funcionaría. Mira el aviso de arriba.', variant: 'destructive' });
      return;
    }
    const ok = await copyToClipboard(d.verificarUrl);
    toast(ok ? { title: 'Enlace de verificación copiado', description: d.verificarUrl } : { title: 'No se pudo copiar', description: d.verificarUrl, variant: 'destructive' });
  }

  // ── exportar ────────────────────────────────────────────────────
  async function exportar() {
    setExportando(true);
    try {
      const todo = { ...filtros, todo: '1' as const };
      type FilaX = Record<string, unknown>;
      let filas: FilaX[] = [];
      let truncado = false;
      const deSolicitud = (c: Solicitud, estado: string): FilaX => ({
        estado,
        nombreDiploma: c.solicitud?.nombre ?? '',
        nombreMoodle: c.titular.nombre ?? '',
        email: c.titular.email ?? '',
        campus: nombreCampus(c.centro),
        formacion: c.curso.nombre,
        solicitada: fechaExcel(c.solicitud?.en),
        nota: c.notaFinal,
        nexpediente: c.nexpediente ?? c.diploma?.nexpediente ?? '',
        decision: c.decision ? `${c.decision.decision} · ${c.decision.decididoPor}` : '',
        decididaEn: fechaExcel(c.decision?.decididoEn),
        motivo: c.decision?.motivo ?? '',
        avisoRechazo: c.avisoRechazo ? `${ROTULO_AVISO[c.avisoRechazo.resultado] ?? c.avisoRechazo.resultado} · ${c.avisoRechazo.por}` : '',
      });
      const deDiploma = (d: Diploma): FilaX => ({
        nexpediente: d.nexpediente,
        alumno: d.alumno,
        campus: nombreCampus(d.centro),
        titulacion: d.titulacion,
        emitido: fechaExcel(d.emitidoEn),
        emitidaPor: d.emitidaPor ?? '',
        aviso: d.aviso ? ROTULO_AVISO[d.aviso.resultado] ?? d.aviso.resultado : delCrm(d) ? 'pendiente de aviso' : 'emitido fuera del CRM',
        avisoEn: fechaExcel(d.aviso?.en),
        avisoPor: d.aviso?.por ?? '',
        revocadoEn: fechaExcel(d.revocacion?.en),
        revocadoPor: d.revocacion?.por ?? '',
        motivoRevocacion: d.revocacion?.motivo ?? '',
        revertidoEn: fechaExcel(d.anulacion?.en),
        revertidoPor: d.anulacion?.por ?? '',
        motivoReversion: d.anulacion?.motivo ?? '',
        reemitidoComo: d.anulacion?.sustituidaPor ?? '',
        // El que vale hoy (si se revirtió dos veces, «Reemitido como» también está anulado). Un
        // Certifex que aún no manda `vigente`: el de «Reemitido como».
        valeHoy: (d.anulacion && d.anulacion.vigente !== undefined ? d.anulacion.vigente : d.anulacion?.sustituidaPor) ?? '',
        verificar: d.verificarUrl ?? '',
      });
      const deTerminado = (c: Terminado): FilaX => ({
        alumno: c.titular.nombre ?? '',
        email: c.titular.email ?? '',
        campus: nombreCampus(c.centro),
        formacion: c.curso.nombre,
        nota: c.notaFinal,
        avance: `${c.actividades.calificadas}/${c.actividades.total}`,
        enCrm: c.crm ? `${c.crm.ventas} ${c.crm.ventas === 1 ? 'venta' : 'ventas'}` : c.crm === null ? 'no está' : '',
        aviso: fechaExcel(c.aviso?.recibidoEn),
      });
      if (pestana === 'terminados') {
        const t = await diplomasApi.terminados({ centro: filtros.centro, curso: filtros.curso, q: filtros.q, todo: '1' });
        truncado = !!t.data.truncado;
        filas = t.data.filas.map(deTerminado);
      } else if (pestana === 'pendientes' || pestana === 'rechazados') {
        const s = await diplomasApi.solicitudes({ ...todo, estado: pestana === 'pendientes' ? 'pendiente' : 'rechazada' });
        truncado = !!s.data.truncado;
        filas = s.data.filas.map((c) => deSolicitud(c, pestana === 'pendientes' ? 'Por decidir' : 'Rechazada'));
        if (pestana === 'pendientes') {
          filas.push(...despues.porAvisar.map((c) => deSolicitud(c, 'Emitido, falta enviarlo')));
          filas.push(...despues.sinEmitir.map((c) => deSolicitud(c, 'Aprobado sin diploma')));
        }
      } else {
        const d = await diplomasApi.diplomas({ ...todo, estado: pestana === 'enviados' ? 'vigentes' : pestana === 'revertidos' ? 'anulados' : 'revocados', aviso: pestana === 'enviados' && filtroAviso ? filtroAviso : undefined });
        truncado = !!d.data.truncado;
        filas = d.data.filas.map(deDiploma);
      }
      // Las fechas van como texto en hora de Madrid («09/10/2026 14:30»), y cada columna con
      // su ancho: con el de por defecto salían «####» y nombres cortados.
      const col = (key: string, label: string, width: number, type: ExportColumn<FilaX>['type'] = 'string'): ExportColumn<FilaX> => ({ key, label, type, width, value: (r) => r[key] });
      const F = 18; // una fecha con hora
      const columnas = pestana === 'terminados'
        ? [col('alumno', 'Alumno (Moodle)', 32), col('email', 'Correo', 34), col('campus', 'Campus', 20), col('formacion', 'Formación', 48),
          col('nota', 'Nota', 8, 'number'), col('avance', 'Actividades calificadas', 14), col('enCrm', 'En el CRM', 14), col('aviso', 'Aviso recibido', F)]
        : pestana === 'pendientes' || pestana === 'rechazados'
          ? [col('estado', 'Estado', 22), col('nombreDiploma', 'Nombre para el diploma', 32), col('nombreMoodle', 'Nombre en Moodle', 28), col('email', 'Correo', 34),
            col('campus', 'Campus', 20), col('formacion', 'Formación', 48), col('solicitada', 'Solicitada', F), col('nota', 'Nota', 8, 'number'),
            col('nexpediente', 'Nº expediente', 24), col('decision', 'Decisión', 36), col('decididaEn', 'Decidida', F), col('motivo', 'Motivo', 48), col('avisoRechazo', 'Aviso de rechazo', 36)]
          : pestana === 'revertidos'
            // #351: el número anulado, quién, cuándo, por qué y con cuál se volvió a emitir.
            ? [col('nexpediente', 'Nº expediente anulado', 24), col('alumno', 'Alumno', 32), col('campus', 'Campus', 20), col('titulacion', 'Titulación', 48),
              col('emitido', 'Emitido', F), col('emitidaPor', 'Emitido por', 34), col('revertidoEn', 'Revertido', F), col('revertidoPor', 'Revertido por', 34),
              col('motivoReversion', 'Motivo', 48), col('reemitidoComo', 'Reemitido como', 24), col('valeHoy', 'Vale hoy', 24)]
          : pestana === 'revocados'
            // Revocado no hay aviso que enseñar: sin esas columnas.
            ? [col('nexpediente', 'Nº expediente', 24), col('alumno', 'Alumno', 32), col('campus', 'Campus', 20), col('titulacion', 'Titulación', 48),
              col('emitido', 'Emitido', F), col('emitidaPor', 'Emitido por', 34), col('revocadoEn', 'Revocado', F), col('revocadoPor', 'Revocado por', 34),
              col('motivoRevocacion', 'Motivo de revocación', 48), col('verificar', 'Enlace de verificación', 50)]
            : [col('nexpediente', 'Nº expediente', 24), col('alumno', 'Alumno', 32), col('campus', 'Campus', 20), col('titulacion', 'Titulación', 48),
              col('emitido', 'Emitido', F), col('emitidaPor', 'Emitido por', 34), col('aviso', 'Aviso al alumno', 24), col('avisoEn', 'Aviso aprobado', F),
              col('avisoPor', 'Aviso aprobado por', 34), col('verificar', 'Enlace de verificación', 50)];
      await runExport({
        context: 'certifex-diplomas',
        filename: `diplomas-${pestana}-${hoy()}`,
        format: 'xlsx',
        columns: columnas,
        config: columnas.map((c) => ({ key: c.key, label: c.label, included: true })),
        rows: filas,
      });
      toast({
        title: `${filas.length} ${filas.length === 1 ? 'fila exportada' : 'filas exportadas'}`,
        description: truncado ? 'Hay más de 10 000: acota con los filtros para sacarlo todo.' : undefined,
        variant: truncado ? 'destructive' : undefined,
      });
    } catch (e) {
      toast({ title: 'No se pudo exportar', description: (e as Error).message, variant: 'destructive' });
    } finally { setExportando(false); }
  }

  // ── sin conexión ────────────────────────────────────────────────
  const reintentarEstado = (
    <Button size="sm" variant="outline" onClick={() => setComprobar((n) => n + 1)}>
      <ArrowClockwise size={13} className="mr-1.5" /> Reintentar
    </Button>
  );
  // No se pudo preguntar (500, red, 403): no se sabe si está conectado.
  if (errorEstado) {
    return (
      <Card padding="none">
        <EmptyState icon={Warning} title="No se pudo comprobar la conexión con Certifex" description={errorEstado} action={reintentarEstado} />
      </Card>
    );
  }
  if (conexion && !conexion.conectado) {
    return (
      <Card padding="none">
        <EmptyState
          icon={PlugsConnected}
          title="Certifex no está conectado"
          // Sin `error`, el servidor dice de verdad que falta configurarlo; con él, Certifex
          // está configurado pero no contesta o no acepta la clave.
          description={conexion.error || 'Faltan CERTIFEX_API_URL y CERTIFEX_CRM_CLAVE en el .env del servidor del CRM.'}
          action={reintentarEstado}
        />
      </Card>
    );
  }

  // En Revertidos (#351) las fechas son las de la reversión (es por lo que filtra el servidor).
  const fechaRotulo = pestana === 'revertidos' ? 'Revertido' : pestana === 'enviados' || pestana === 'revocados' ? 'Emitido' : 'Solicitado';
  // #1201: en lote, como «Aprobar y emitir (n)»: lo que no se puede enviar (ya enviado, sin correo
  // en la ficha, emitido fuera del CRM, revocado, revertido) se queda fuera y se dice por qué. Lo
  // de fuera, y volver a mandar lo ya enviado, va de uno en uno («Reenviar» en su fila).
  const elegidosEmitidos = pestana === 'enviados' ? diplomas.filter((d) => elegidas.has(d.nexpediente)) : [];
  const enviables = elegidosEmitidos.filter((d) => !motivoSinEnviar(d)).map((d) => d.nexpediente);
  const fueraDelEnvio = contarFuera(elegidosEmitidos);
  const textoFueraDelEnvio = textoFuera(fueraDelEnvio);
  const enviablesDeMas = enviables.length > TOPE_ENVIO_LOTE;

  return (
    <div className="space-y-5 pb-24 [&_[data-recorrido]]:scroll-mt-40">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="inline-flex flex-wrap items-center gap-2">
          {conexion?.conectado
            ? <StatusDot tono="success">Conectado{conexion.nombre ? ` como ${conexion.nombre}` : ''}</StatusDot>
            : 'Conectando con Certifex…'}
          {soloLectura ? (
            <span role="status" title="Puedes ver los diplomas de tus campus. Aprobar, emitir y enviar lo hace administración o quien tenga «Diplomas (Certifex) · Emitir»; corregir y revocar, administración."
              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Eye size={12} aria-hidden /> Solo lectura
            </span>
          ) : (
            <span>· Emitir no avisa al alumno: el correo sale solo cuando lo apruebas aquí</span>
          )}
        </span>
        <div className="flex flex-wrap gap-2">
          {/* #954: el recorrido de Diplomas, con el paso de revisar el temario. */}
          <VerRecorrido id="diplomas" compacto />
          {!soloLectura && (
            <Button size="sm" onClick={() => setCreandoNuevo(true)} disabled={!conexion?.conectado || !campus?.length}>
              <Plus size={13} weight="bold" className="mr-1.5" /> Nuevo diploma
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={recargar} disabled={trabajando || !conexion?.conectado}>
            <ArrowClockwise size={13} weight="bold" className="mr-1.5" /> Actualizar
          </Button>
          <Button variant="outline" size="sm" onClick={exportar} disabled={exportando || !conexion?.conectado}>
            <FileXls size={13} weight="bold" className="mr-1.5" /> {exportando ? 'Exportando…' : 'Exportar a Excel'}
          </Button>
        </div>
      </div>

      {/* La salud del enlace con cada Moodle (latido diario del plugin). */}
      <SaludCampus campus={campus} />

      {/* Certifex en una dirección local: sus enlaces no abrirían (Certifex#96). */}
      <AvisoCasiListo />
      <AvisoDireccionPublica conexion={conexion} />

      {/* Contadores: del campus elegido, o de todos. */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <KpiCard icon={HourglassMedium} iconBg="bg-info-soft text-info-soft-foreground" label="Por decidir" value={resumen ? resumen.pendientes.toLocaleString('es') : '…'} />
        {/* Lo mismo que el filtro «Pendiente de aviso» de Emitidos: emitido por el CRM y sin aviso. */}
        <KpiCard icon={PaperPlaneTilt} iconBg="bg-warning-soft text-warning-soft-foreground" label="Por enviar al alumno" value={resumen ? (resumen.porEnviar ?? resumen.porAvisar).toLocaleString('es') : '…'} />
        <KpiCard icon={SealCheck} iconBg="bg-success-soft text-success-soft-foreground" label="Diplomas vigentes" value={resumen ? resumen.vigentes.toLocaleString('es') : '…'} />
        <KpiCard icon={XCircle} iconBg="bg-destructive-soft text-destructive-soft-foreground" label="Rechazadas" value={resumen ? resumen.rechazadas.toLocaleString('es') : '…'} />
        <KpiCard icon={Prohibit} iconBg="bg-muted text-muted-foreground" label="Revocados" value={resumen ? resumen.revocados.toLocaleString('es') : '…'} />
      </div>

      {correoApagado && (
        <div role="status" className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground">
          <Warning size={18} weight="bold" className="mt-0.5 flex-none" />
          <div className="flex-1">
            <p className="font-semibold">Aprobado, pero el correo está apagado en el servidor de Certifex</p>
            <p className="mt-0.5">El envío queda aprobado y registrado a tu nombre, pero <strong>no ha salido ningún correo</strong>. Cuando se encienda el correo en Certifex, usa «Reenviar».</p>
          </div>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setCorreoApagado(false)} className="rounded p-1 hover:bg-background/40"><X size={14} /></button>
        </div>
      )}

      {fallos.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium text-destructive-soft-foreground">
              {cuantos(fallos)} {cuantos(fallos) === 1 ? 'no se ha podido completar' : 'no se han podido completar'}
            </span>
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => { setFallos([]); setHechos([]); }}>Cerrar</button>
          </div>
          <ul className="space-y-1">
            {fallos.slice(0, 12).map((f, i) => (
              <li key={i} className="text-xs"><span className="font-medium">{f.quien}:</span> <span className="text-muted-foreground">{f.error}</span></li>
            ))}
          </ul>
          {fallos.length > 12 && <p className="mt-1 text-xs text-muted-foreground">y {fallos.length - 12} más.</p>}
          {hechos.length > 0 && (
            <div className="mt-2 border-t border-destructive/20 pt-2">
              <p className="mb-1 text-xs font-medium text-foreground">
                {hechos.length} {hechos.length === 1 ? 'sí se ha emitido' : 'sí se han emitido'} (pendientes de enviar al alumno):
              </p>
              <ul className="space-y-1">
                {hechos.slice(0, 12).map((h) => (
                  <li key={h.nexpediente} className="text-xs"><span className="font-medium">{h.quien}:</span> <span className="font-mono text-muted-foreground">{h.nexpediente}</span></li>
                ))}
              </ul>
              {hechos.length > 12 && <p className="mt-1 text-xs text-muted-foreground">y {hechos.length - 12} más.</p>}
            </div>
          )}
        </div>
      )}

      {notas.length > 0 && (
        <div role="status" className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium text-warning-soft-foreground">
              {notas.length} {notas.length === 1 ? 'diploma emitido' : 'diplomas emitidos'} sin programa del CRM: llevan lo de Moodle
            </span>
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setNotas([])}>Cerrar</button>
          </div>
          <ul className="space-y-1">
            {notas.slice(0, 12).map((f, i) => (
              <li key={i} className="text-xs"><span className="font-medium">{f.quien}:</span> <span className="text-muted-foreground">{f.error}</span></li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-muted-foreground">Revisa su PDF antes de enviarlo. Si el temario no es el bueno, corrige la venta o el catálogo antes de emitir los siguientes.</p>
        </div>
      )}

      {/* #1611: Certifex no volvió a mandar lo que el alumno ya tenía. No es un fallo: se dice aparte. */}
      {yaLoTenian.length > 0 && (
        <div role="status" data-envio="ya-lo-tenian" className="rounded-lg border border-info/30 bg-info-soft px-4 py-3 text-sm">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-medium text-info-soft-foreground">{textoYaLoTenian(yaLoTenian.length)}</span>
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setYaLoTenian([])}>Cerrar</button>
          </div>
          <ul className="space-y-1">
            {yaLoTenian.slice(0, 12).map((f, i) => (
              <li key={i} className="text-xs"><span className="font-medium">{f.quien}:</span> <span className="text-muted-foreground">{f.error}</span></li>
            ))}
          </ul>
          {yaLoTenian.length > 12 && <p className="mt-1 text-xs text-muted-foreground">y {yaLoTenian.length - 12} más.</p>}
        </div>
      )}

      <Card padding="none">
        {/* Pestañas y filtros */}
        <CardSection className="flex flex-wrap items-center gap-2" data-recorrido="diplomas-pestanas">
          {PESTANAS.filter((p) => p.clave !== 'revertidos' || !sinRevertidos || pestana === 'revertidos').map((p) => (
            <Pestana key={p.clave} activa={pestana === p.clave} cuenta={contar(p.clave)} onClick={() => irA(p.clave)}>{p.rotulo}</Pestana>
          ))}
        </CardSection>
        <CardSection className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Campus
            <Select<string>
              value={centro}
              onChange={setCentro}
              ariaLabel="Campus"
              className="w-48 normal-case tracking-normal"
              options={[{ value: '', label: 'Todos los campus' }, ...(campus ?? []).map((c) => ({ value: c.codigo, label: c.nombre }))]}
            />
          </label>
          <div className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Formación
            {centro ? (
              <SearchableSelect
                value={curso}
                onChange={setCurso}
                ariaLabel="Formación"
                allLabel="Todas las formaciones"
                placeholder="Buscar formación…"
                maxWidth="260px"
                className="w-[260px] normal-case tracking-normal"
                options={cursos.map((c) => ({ value: String(c.cursoRef), label: c.cursoNombre }))}
              />
            ) : (
              <span className="flex h-9 w-[260px] items-center rounded-md border border-dashed border-border px-3 text-sm normal-case tracking-normal text-muted-foreground">Elige antes un campus</span>
            )}
          </div>
          {conFechas && (
            <>
              <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {fechaRotulo} desde
                <input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)}
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm normal-case text-foreground outline-none dark:[color-scheme:dark] focus:border-primary focus:ring-2 focus:ring-primary/20" />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                hasta
                <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)}
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm normal-case text-foreground outline-none dark:[color-scheme:dark] focus:border-primary focus:ring-2 focus:ring-primary/20" />
              </label>
            </>
          )}
          <div className="min-w-[200px] flex-1 sm:max-w-[300px]">
            <Buscador id="diplomas-buscar" valor={buscar} alCambiar={setBuscar}
              placeholder={pestana === 'enviados' || pestana === 'revocados' || pestana === 'revertidos' ? 'Nombre, nº de expediente o titulación…' : 'Nombre o correo…'} />
          </div>
          {hayFiltros && (
            <button type="button" className="h-9 text-xs text-muted-foreground underline hover:text-foreground"
              onClick={() => { setCentro(''); setCurso(''); setDesde(''); setHasta(''); setBuscar(''); setFiltroAviso(''); }}>
              Limpiar filtros
            </button>
          )}
        </CardSection>
        {pestana === 'terminados' && (
          <CardSection className="text-sm text-muted-foreground">
            Moodle da la formación por terminada, pero el alumno aún no ha pedido su diploma. Cuando lo pida, pasará a Pendientes.
            {!soloLectura && ' Si no lo va a pedir, pásalo tú con «Pasar a pendientes» y emítelo desde allí.'}
          </CardSection>
        )}
        {pestana === 'enviados' && (
          <CardSection className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Aviso al alumno:</span>
            {([['', 'Todos'], ['pendiente', 'Pendiente de aviso'], ['enviado', 'Enviado'], ['no_salio', 'No salió'], ['fuera', 'Emitido fuera del CRM']] as [FiltroAviso | '', string][]).map(([k, r]) => (
              <Pestana key={k || 'todos'} activa={filtroAviso === k} onClick={() => setFiltroAviso(k)}>{r}</Pestana>
            ))}
          </CardSection>
        )}

        {/* Contenido de la pestaña */}
        {error ? (
          <EmptyState icon={Warning} title="No se pudo cargar" description={error} action={<Button size="sm" variant="outline" onClick={recargar}><ArrowClockwise size={13} className="mr-1.5" /> Reintentar</Button>} />
        ) : cargando && !solicitudes.length && !diplomas.length && !terminados.length ? (
          <Esqueleto />
        ) : pestana === 'terminados' ? (
          terminados.length === 0 ? (
            <EmptyState icon={FlagCheckered} title={hayFiltros ? 'Nada coincide con los filtros' : 'Nadie ha terminado sin pedir el diploma'}
              description={hayFiltros ? 'Prueba con otros filtros o límpialos.' : 'Cuando Moodle dé una formación por terminada y el alumno no pida su diploma, aparecerá aquí.'} />
          ) : (
            <TablaDesplazable>
              <table className="w-full min-w-[860px] text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b border-border">
                    <Th className="pl-4">Alumno</Th>
                    <Th>Formación</Th>
                    <Th className="text-right">Nota · avance</Th>
                    <Th>En el CRM</Th>
                    <Th className={soloLectura ? 'pr-4' : undefined}>Aviso de Certifex</Th>
                    {!soloLectura && <Th className={cn('pr-4 text-right', ACCIONES_TH)}>Acción</Th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {terminados.map((c) => (
                    <tr key={c.matriculaId} className="group align-top hover:bg-muted/40">
                      <td className="px-2 py-3 pl-4">
                        <div className="max-w-[260px] truncate font-semibold" title={c.titular.nombre ?? undefined}>{c.titular.nombre || '—'}</div>
                        <div className="max-w-[260px] truncate text-xs text-muted-foreground" title={c.titular.email ?? undefined}>{c.titular.email || 'sin correo'}</div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="max-w-[280px] truncate" title={c.curso.nombre}>{c.curso.nombre}</div>
                        <div className="text-xs text-muted-foreground">{nombreCampus(c.centro)}</div>
                      </td>
                      <td className="px-2 py-3 text-right">
                        <div className="tabular-nums">{notaTexto(c.notaFinal, c.umbral)}</div>
                        <div className="mt-1"><Avance hechas={c.actividades.calificadas} total={c.actividades.total} /></div>
                        <div className="mt-0.5"><Entregas e={c.entregas} /></div>
                      </td>
                      <td className="px-2 py-3"><EnElCrmEtiqueta crm={c.crm} /></td>
                      <td className={cn('whitespace-nowrap px-2 py-3 text-xs', soloLectura && 'pr-4')}>
                        {c.aviso?.recibidoEn ? fechaHora(c.aviso.recibidoEn) : <span className="text-muted-foreground">Sin aviso</span>}
                      </td>
                      {!soloLectura && (
                        <td className={cn('px-2 py-3 pr-4 text-right', accionesTd())}>
                          <Button size="sm" variant="secondary" disabled={trabajando || pidiendo !== null} aria-busy={pidiendo === c.matriculaId}
                            aria-label={`Pasar a pendientes a ${c.titular.nombre || c.titular.email || `la matrícula ${c.matriculaId}`}`}
                            title="Pide el diploma por el alumno: pasa a Pendientes para revisarlo, aprobarlo y emitirlo"
                            onClick={() => pedirAPendientes(c)}>
                            <HourglassMedium size={14} className="mr-1.5" /> {pidiendo === c.matriculaId ? 'Pasando…' : 'Pasar a pendientes'}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TablaDesplazable>
          )
        ) : pestana === 'pendientes' ? (
          <>
            {despues.porAvisar.length > 0 && (
              <BloquePorAvisar
                filas={despues.porAvisar}
                nombreCampus={nombreCampus}
                elegidas={elegidasAviso}
                alternar={(k) => alternar(setElegidasAviso, k)}
                todas={() => setElegidasAviso(elegidasAviso.size === despues.porAvisar.length ? new Set() : new Set(despues.porAvisar.map((c) => c.nexpediente!)))}
                ocupado={trabajando}
                verPdf={(c) => c.diploma && abrirFicha(c.diploma, !soloLectura)}
                enviar={(exps) => setDialogo({ tipo: 'avisos', exps, reenvio: false })}
                soloLectura={soloLectura}
                revertir={puedeRevertir ? (c) => abrir({ tipo: 'revertir', nexpediente: c.nexpediente!, quien: nombre(c.matriculaId) }) : undefined}
                motivoSinRevertir={motivoSinRevertir}
              />
            )}
            {despues.sinEmitir.length > 0 && (
              <div className="border-b border-border bg-info-soft/40 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">Aprobados sin diploma ({despues.sinEmitir.length})</p>
                    <p className="text-xs text-muted-foreground">El visto bueno está dado y no tienen diploma: la emisión no terminó, o se revirtió para corregirlo. Se puede emitir.</p>
                  </div>
                  {!soloLectura && (
                    <div className="flex flex-col items-end gap-1">
                      <Button size="sm" variant="secondary" disabled={trabajando || sinEmitirConDni.length === 0}
                        title={sinEmitirConDni.length === 0 ? TITULO_SIN_DNI : undefined}
                        onClick={() => setDialogo({ tipo: 'emitir', ids: sinEmitirConDni.map((c) => c.matriculaId), sinDni: sinEmitirSinDni })}>
                        <Certificate size={14} className="mr-1.5" /> Emitir {sinEmitirConDni.length}
                      </Button>
                      {sinEmitirSinDni > 0 && (
                        <span className="text-[11px] font-medium text-destructive" role="status">
                          {sinEmitirConDni.length === 0 ? `${PON_EL_DNI}: ` : ''}{sinEmitirSinDni} sin DNI no {sinEmitirSinDni === 1 ? 'se emite' : 'se emiten'} (es obligatorio)
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {despues.sinEmitir.slice(0, 20).map((c) => (
                    <li key={c.matriculaId} className="inline-flex items-center gap-1">
                      <Etiqueta tono={!tieneDni(c) ? 'destructive' : c.programaCrm?.programa ? 'info' : 'warning'}>
                        {nombre(c.matriculaId)}{c.solicitud?.revisado ? ' (nombre revisado)' : ''} · {c.curso.nombre} · {lineaPrograma(c.programaCrm)}{tieneDni(c) ? '' : ' · falta el DNI'}
                      </Etiqueta>
                      {c.revertido && (
                        <span title={`Revertido por ${c.revertido.por} el ${fecha(c.revertido.en)}: ${c.revertido.motivo}`}>
                          <Etiqueta tono="neutral">Revertido · {c.revertido.nexpediente} anulado</Etiqueta>
                        </span>
                      )}
                      {!soloLectura && (
                        <button type="button" disabled={trabajando} onClick={() => setEditando(c)}
                          aria-label={tieneDni(c) ? `Editar los datos de ${nombre(c.matriculaId)}` : `Poner el DNI de ${nombre(c.matriculaId)}`}
                          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50">
                          <NotePencil size={12} /> {tieneDni(c) ? 'Editar' : 'Poner DNI'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-2 px-4 pt-3">
              <h3 className="text-sm font-semibold">Por decidir</h3>
              {!soloLectura && <span className="text-xs text-muted-foreground">Revisa el nombre que se imprimirá antes de aprobar</span>}
            </div>
            {solicitudes.length === 0 ? (
              <EmptyState
                icon={CheckCircle}
                title={hayFiltros ? 'Nada coincide con los filtros' : 'No hay solicitudes por decidir'}
                description={hayFiltros ? 'Prueba con otros filtros o límpialos.' : 'Cuando un alumno termine su formación y pida su diploma desde Moodle, aparecerá aquí y sonará la campana.'}
              />
            ) : (
              <TablaDesplazable>
                <table className="w-full min-w-[980px] text-sm">
                  <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr className="border-b border-border">
                      {!soloLectura && <th className="w-10 px-4 py-2 text-left"><Casilla id="diplomas-elegir-todas" etiqueta="Elegir toda la página" marcada={todas} alCambiar={() => setElegidas(todas ? new Set() : new Set(filasClave))} /></th>}
                      <Th className={soloLectura ? 'pl-4' : undefined}>Nombre para el diploma</Th>
                      <Th data-recorrido="diplomas-temario">Formación · programa a imprimir</Th>
                      <Th>Solicitado</Th>
                      <Th className="text-right">Nota · avance</Th>
                      <Th className={soloLectura ? 'pr-4' : undefined}>En el CRM</Th>
                      {!soloLectura && <Th data-recorrido="diplomas-aprobar" className={cn('pr-4 text-right', ACCIONES_TH)}>Acciones</Th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {solicitudes.map((c) => {
                      const k = String(c.matriculaId);
                      // #791: a quien ya se le pidieron los datos no se le ofrece «Aprobar y emitir»
                      // como a los demás: se dice que se espera al alumno (y hasta cuándo).
                      const datos = c.confirmacion ? leerConfirmacion(c.confirmacion) : null;
                      const esperando = !!datos && !datos.puedeEmitir;
                      return (
                        <tr key={k} className={cn('group align-top transition-colors', elegidas.has(k) ? 'bg-primary/5' : 'hover:bg-muted/40')}>
                          {!soloLectura && <td className="px-4 py-3"><Casilla id={`diplomas-elegir-${k}`} etiqueta={`Elegir a ${nombre(c.matriculaId)}`} marcada={elegidas.has(k)} alCambiar={() => alternar(setElegidas, k)} /></td>}
                          <td className={cn('px-2 py-3', soloLectura && 'pl-4')}>
                            <NombreDiploma c={c} />
                            <CorreoDelAlumno c={c} />
                            <div className="flex flex-wrap items-center gap-1.5">
                              {FIRMA_EN_DIPLOMA && administra && <FirmaEnFila c={c} alSubir={() => setEditando(c)} deshabilitado={trabajando} />}
                              {datos && <EtiquetaDiploma lectura={datos} className="mt-1" />}
                              {soloLectura
                                ? (tieneDni(c)
                                  ? <div className="mt-1"><Etiqueta tono="neutral">{c.titular.tipoDocumento || 'DNI'} {c.titular.dni}</Etiqueta></div>
                                  : <div className="mt-1"><Etiqueta tono="destructive">Sin DNI</Etiqueta></div>)
                                : <DniEnFila c={c} alPoner={() => setEditando(c)} deshabilitado={trabajando} />}
                            </div>
                          </td>
                          <td className="px-2 py-3">
                            <div className="max-w-[260px] truncate" title={c.curso.nombre}>{c.curso.nombre}</div>
                            <div className="text-xs text-muted-foreground">{nombreCampus(c.centro)}</div>
                            <TituloCambiado c={c} />
                            <ProgramaAImprimir p={c.programaCrm} deMoodle={esDeMoodle(c)} />
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 text-xs">{fecha(c.solicitud?.en)}</td>
                          <td className="px-2 py-3 text-right">
                            <div className="tabular-nums">{c.notaFinal == null ? <span className="text-muted-foreground">—</span> : notaTexto(c.notaFinal, c.umbral)}</div>
                            <div className="mt-1"><Avance hechas={c.actividades.calificadas} total={c.actividades.total} /></div>
                          </td>
                          <td className={cn('px-2 py-3', soloLectura && 'pr-4')}><EnElCrmEtiqueta crm={c.crm} /></td>
                          {!soloLectura && (
                            <td className={cn('px-2 py-3 pr-4', accionesTd(elegidas.has(k)))}>
                              <div className="flex flex-col items-stretch gap-1.5">
                                {esperando ? (
                                  <div role="status" data-confirmacion={c.confirmacion?.estado}
                                    className="flex max-w-[190px] items-start gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
                                    <HourglassMedium size={14} className="mt-px shrink-0 text-info" aria-hidden="true" />
                                    <span>
                                      <span className="block font-semibold text-foreground">
                                        {c.confirmacion?.estado === 'pendiente' ? 'Esperando al alumno' : 'Sin pasar a Certifex'}
                                      </span>
                                      {c.confirmacion?.estado === 'pendiente'
                                        ? `Datos pedidos. Hasta el ${dia(c.confirmacion.caducaEn)}.`
                                        : 'Corrigió sus datos: pásalos antes de emitir.'}
                                      {/* #878: el recordatorio al alumno, si ya salió. */}
                                      {c.confirmacion?.estado === 'pendiente' && textoRecordatorios(c.confirmacion) && (
                                        <span className="mt-0.5 block" data-recordatorio="">{textoRecordatorios(c.confirmacion)}</span>
                                      )}
                                    </span>
                                  </div>
                                ) : !temarioValidado(c) ? (
                                  // #954: sin el temario revisado no se aprueba: primero, a «Editar».
                                  <Button size="sm" variant="secondary" disabled={trabajando} title={TITULO_REVISAR_TEMARIO}
                                    data-temario="sin-revisar"
                                    onClick={() => setEditando(c)} aria-label={`${REVISAR_EL_TEMARIO} de ${nombre(c.matriculaId)}`}>
                                    <BookOpenText size={14} className="mr-1.5" /> {REVISAR_EL_TEMARIO}
                                  </Button>
                                ) : (
                                  <Button size="sm" disabled={trabajando || !tieneDni(c)} title={tieneDni(c) ? undefined : TITULO_SIN_DNI}
                                    aria-describedby={tieneDni(c) ? undefined : `diplomas-sin-dni-${k}`}
                                    onClick={() => setDialogo({ tipo: 'aprobarEmitir', ids: [c.matriculaId] })}>
                                    <SealCheck size={14} className="mr-1.5" /> Aprobar y emitir
                                  </Button>
                                )}
                                {!esperando && !tieneDni(c) && (
                                  <span id={`diplomas-sin-dni-${k}`} className="text-center text-[11px] font-medium text-destructive" title={TITULO_SIN_DNI}>{PON_EL_DNI}</span>
                                )}
                                {/* Rechazar sigue siendo de administración (22/10/2026). */}
                                {administra && (
                                  <Button size="sm" variant="outline" disabled={trabajando} onClick={() => abrir({ tipo: 'rechazar', ids: [c.matriculaId] })}>
                                    <XCircle size={14} className="mr-1.5" /> Rechazar
                                  </Button>
                                )}
                                <Button size="sm" variant="ghost" disabled={trabajando} onClick={() => setEditando(c)} aria-label={`Editar los datos de ${nombre(c.matriculaId)}`}>
                                  <NotePencil size={14} className="mr-1.5" /> Editar
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TablaDesplazable>
            )}
          </>
        ) : pestana === 'rechazados' ? (
          solicitudes.length === 0 ? (
            <EmptyState icon={XCircle} title={hayFiltros ? 'Nada coincide con los filtros' : 'No hay solicitudes rechazadas'}
              description={hayFiltros ? 'Prueba con otros filtros o límpialos.' : 'Lo que rechaces aparecerá aquí, con el motivo, para avisar al alumno.'} />
          ) : (
            <TablaDesplazable>
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b border-border">
                    {/* El aviso de rechazo es de administración: quien solo emite, aquí solo mira. */}
                    {administra && <th className="w-10 px-4 py-2 text-left"><Casilla id="diplomas-elegir-todas" etiqueta="Elegir toda la página" marcada={todas} alCambiar={() => setElegidas(todas ? new Set() : new Set(filasClave))} /></th>}
                    <Th className={!administra ? 'pl-4' : undefined}>Alumno</Th>
                    <Th>Formación</Th>
                    <Th>Motivo</Th>
                    <Th>Rechazada</Th>
                    <Th className={!administra ? 'pr-4' : undefined}>Aviso de rechazo</Th>
                    {administra && <Th className={cn('pr-4 text-right', ACCIONES_TH)}>Acción</Th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {solicitudes.map((c) => {
                    const k = String(c.matriculaId);
                    const a = c.avisoRechazo;
                    return (
                      <tr key={k} className={cn('group align-top transition-colors', elegidas.has(k) ? 'bg-primary/5' : 'hover:bg-muted/40')}>
                        {administra && <td className="px-4 py-3"><Casilla id={`diplomas-elegir-${k}`} etiqueta={`Elegir a ${nombre(c.matriculaId)}`} marcada={elegidas.has(k)} alCambiar={() => alternar(setElegidas, k)} /></td>}
                        <td className={cn('px-2 py-3', !administra && 'pl-4')}>
                          <NombreDiploma c={c} />
                          <div className="mt-0.5 max-w-[260px] truncate text-xs text-muted-foreground">{c.titular.email || 'sin correo'}</div>
                        </td>
                        <td className="px-2 py-3"><div className="max-w-[200px] truncate" title={c.curso.nombre}>{c.curso.nombre}</div><div className="text-xs text-muted-foreground">{nombreCampus(c.centro)}</div></td>
                        <td className="px-2 py-3"><p className="max-w-[260px] text-sm italic text-muted-foreground">«{c.decision?.motivo || 'sin motivo'}»</p></td>
                        <td className="whitespace-nowrap px-2 py-3 text-xs">{fecha(c.decision?.decididoEn)}<div className="max-w-[160px] truncate text-muted-foreground" title={c.decision?.decididoPor}>{c.decision?.decididoPor}</div></td>
                        <td className={cn('px-2 py-3', !administra && 'pr-4')}>
                          {!a ? <StatusDot tono="neutral">Sin avisar</StatusDot>
                            : a.resultado === 'enviado' ? <StatusDot tono="success">Enviado</StatusDot>
                              : a.resultado === 'correo_apagado' ? <StatusDot tono="warning">Aviso aprobado (correo apagado)</StatusDot>
                                : <StatusDot tono="danger">{ROTULO_AVISO[a.resultado] ?? a.resultado}</StatusDot>}
                          {a && <div className="mt-0.5 max-w-[170px] truncate text-[11px] text-muted-foreground" title={a.por}>{fecha(a.en)} · {a.por}</div>}
                        </td>
                        {administra && (
                          <td className={cn('px-2 py-3 pr-4 text-right', accionesTd(elegidas.has(k)))}>
                            <Button size="sm" variant={a?.resultado === 'enviado' ? 'outline' : 'secondary'} disabled={trabajando} onClick={() => setDialogo({ tipo: 'avisoRechazo', ids: [c.matriculaId] })}>
                              <Envelope size={14} className="mr-1.5" /> {a ? 'Reenviar aviso' : 'Enviar aviso de rechazo'}
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TablaDesplazable>
          )
        ) : diplomas.length === 0 ? (
          <EmptyState
            icon={pestana === 'enviados' ? Certificate : Prohibit}
            title={hayFiltros ? 'Nada coincide con los filtros' : pestana === 'enviados' ? 'Todavía no hay diplomas emitidos' : pestana === 'revertidos' ? 'No hay diplomas revertidos' : 'No hay diplomas revocados'}
            description={hayFiltros ? 'Prueba con otros filtros o límpialos.' : pestana === 'enviados' ? 'Al aprobar y emitir una solicitud, el diploma aparece aquí.' : pestana === 'revertidos' ? 'Un diploma revertido antes de enviarlo sale aquí: el número anulado, quién, cuándo, por qué y con qué número se volvió a emitir.' : 'Un diploma revocado sale aquí con su motivo, quién y cuándo.'}
          />
        ) : (
          <TablaDesplazable>
            <table className="w-full min-w-[980px] text-sm">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr className="border-b border-border">
                  {pestana === 'enviados' && !soloLectura && <th className="w-10 px-4 py-2 text-left"><Casilla id="diplomas-elegir-todas" etiqueta="Elegir toda la página" marcada={todas} alCambiar={() => setElegidas(todas ? new Set() : new Set(filasClave))} /></th>}
                  <Th className={pestana === 'revocados' || pestana === 'revertidos' || soloLectura ? 'pl-4' : undefined}>Alumno</Th>
                  <Th>Titulación</Th>
                  <Th>Emitido</Th>
                  {pestana === 'enviados' ? <Th>Aviso al alumno</Th> : pestana === 'revertidos' ? <><Th>Revertido</Th><Th>Motivo</Th><Th>Reemitido como</Th></> : <><Th>Revocado</Th><Th>Motivo</Th></>}
                  <Th className={cn('pr-4 text-right', ACCIONES_TH)}>Acciones</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {diplomas.map((d) => {
                  const k = d.nexpediente;
                  return (
                    <tr key={k} className={cn('group align-top transition-colors', elegidas.has(k) ? 'bg-primary/5' : 'hover:bg-muted/40')}>
                      {pestana === 'enviados' && !soloLectura && <td className="px-4 py-3"><Casilla id={`diplomas-elegir-${k}`} etiqueta={`Elegir ${k}`} marcada={elegidas.has(k)} alCambiar={() => alternar(setElegidas, k)} /></td>}
                      <td className={cn('px-2 py-3', (pestana === 'revocados' || pestana === 'revertidos' || soloLectura) && 'pl-4')}>
                        <div className="max-w-[180px] truncate font-semibold" title={d.alumno}>{d.alumno}</div>
                        <div className="select-all font-mono text-[11px] text-primary">{d.nexpediente}</div>
                      </td>
                      <td className="px-2 py-3"><div className="max-w-[170px] truncate" title={d.titulacion}>{d.titulacion}</div><div className="text-xs text-muted-foreground">{nombreCampus(d.centro)}</div></td>
                      <td className="whitespace-nowrap px-2 py-3 text-xs">{fecha(d.emitidoEn)}<div className="max-w-[120px] truncate text-muted-foreground" title={d.emitidaPor ?? undefined}>{d.emitidaPor}</div></td>
                      {pestana === 'enviados' ? (
                        <td className="px-2 py-3"><EstadoAviso d={d} verEnvio={() => abrirFicha(d, !soloLectura && !d.aviso && delCrm(d))} /></td>
                      ) : pestana === 'revertidos' ? (
                        <>
                          <td className="whitespace-nowrap px-2 py-3 text-xs">{fecha(d.anulacion?.en)}<div className="max-w-[160px] truncate text-muted-foreground" title={d.anulacion?.por ?? undefined}>{d.anulacion?.por || '—'}</div></td>
                          <td className="px-2 py-3"><p className="max-w-[260px] text-sm italic text-muted-foreground">«{d.anulacion?.motivo || 'sin motivo'}»</p></td>
                          <td className="px-2 py-3">{d.anulacion?.sustituidaPor
                            ? <>
                                <span className="select-all font-mono text-[11px] text-primary">{d.anulacion.sustituidaPor}</span>
                                {/* Después se revocó un diploma de ese curso (este u otro posterior): curso cerrado. */}
                                {d.anulacion.cursoCerrado ? (
                                  <div className="text-[11px] text-muted-foreground">después se revocó un diploma de ese curso: curso cerrado, no se vuelve a emitir</div>
                                ) : null}
                                {/* Revertido más de una vez: ese también está anulado. Se dice cuál vale hoy. */}
                                {!d.anulacion.cursoCerrado && d.anulacion.vigente !== undefined && d.anulacion.vigente !== d.anulacion.sustituidaPor && (
                                  <div className="text-[11px] text-muted-foreground">
                                    {d.anulacion.vigente ? <>también revertido; hoy vale <span className="select-all font-mono text-primary">{d.anulacion.vigente}</span></> : 'también revertido; aún sin otro'}
                                  </div>
                                )}
                              </>
                            : d.anulacion?.cursoCerrado
                              // Sin reemitir y con un diploma de ese curso revocado: no vuelve a «Aprobados sin diploma».
                              ? <span className="text-xs text-muted-foreground">No: se revocó un diploma de ese curso, curso cerrado</span>
                              : <span className="text-xs text-muted-foreground">Todavía no (está en «Aprobados sin diploma»)</span>}</td>
                        </>
                      ) : (
                        <>
                          <td className="whitespace-nowrap px-2 py-3 text-xs">{fecha(d.revocacion?.en)}<div className="max-w-[160px] truncate text-muted-foreground" title={d.revocacion?.por ?? undefined}>{d.revocacion?.por || '—'}</div></td>
                          <td className="px-2 py-3"><p className="max-w-[260px] text-sm italic text-muted-foreground">«{d.revocacion?.motivo || 'sin motivo'}»</p></td>
                        </>
                      )}
                      <td className={cn('px-2 py-3 pr-4', accionesTd(elegidas.has(k)))}>
                        <div className="flex justify-end gap-1.5 whitespace-nowrap">
                          {pestana === 'enviados' && !soloLectura && (
                            !d.aviso && !delCrm(d) ? (
                              // Emitido fuera del CRM: nadie lo tiene pendiente. Reenviar es secundario y pide confirmación.
                              <Button size="sm" variant="ghost" disabled={trabajando}
                                onClick={() => abrir({ tipo: 'avisos', exps: [d.nexpediente], reenvio: true, fuera: true })}>
                                <PaperPlaneTilt size={14} className="mr-1.5" /> Reenviar
                              </Button>
                            ) : (
                              <Button size="sm" variant={d.aviso ? 'outline' : 'default'} disabled={trabajando}
                                onClick={() => abrir({ tipo: 'avisos', exps: [d.nexpediente], reenvio: !!d.aviso })}>
                                <PaperPlaneTilt size={14} className="mr-1.5" /> {d.aviso ? 'Reenviar' : 'Enviar al alumno'}
                              </Button>
                            )
                          )}
                          {/* Revocado, Certifex ya no sirve su PDF (404): solo el enlace, que dice «revocado». */}
                          {pestana === 'enviados' && <IconoAccion etiqueta="Ver PDF" onClick={() => abrirFicha(d, !soloLectura && !d.aviso && delCrm(d))}><FilePdf size={15} /></IconoAccion>}
                          {/* Un número anulado (Revertidos) no se verifica: su enlace da «no existe». No se ofrece. */}
                          {!d.anulada && <IconoAccion etiqueta={d.verificarUrl ? 'Copiar enlace de verificación' : 'Sin enlace público: Certifex no tiene una dirección que abra desde fuera'} disabled={!d.verificarUrl} onClick={() => copiarEnlace(d)}><LinkSimple size={15} /></IconoAccion>}
                          {/* #351: lo emitido desde el CRM y aún sin enviar se revierte también aquí
                              (p. ej. lo emitido desde Certificaciones › Emisiones, que no sale en Pendientes). */}
                          {pestana === 'enviados' && puedeRevertir && !d.aviso && !d.entregado && !d.revocada && !d.anulada && delCrm(d) && d.revertibleAqui !== false && (
                            <IconoAccion etiqueta={motivoSinRevertir ?? `Revertir ${d.nexpediente}`} disabled={trabajando || !!motivoSinRevertir}
                              onClick={() => abrir({ tipo: 'revertir', nexpediente: d.nexpediente, quien: d.alumno })}><ArrowCounterClockwise size={15} /></IconoAccion>
                          )}
                          {pestana === 'enviados' && administra && (
                            <>
                              <IconoAccion etiqueta="Corregir nombre" disabled={trabajando} onClick={() => abrir({ tipo: 'corregir', d, campo: 'alumno_nombre' })}><PencilSimple size={15} /></IconoAccion>
                              <IconoAccion etiqueta="Corregir título" disabled={trabajando} onClick={() => abrir({ tipo: 'corregir', d, campo: 'titulacion' })}><TextT size={15} /></IconoAccion>
                              <IconoAccion etiqueta="Revocar" peligro disabled={trabajando} onClick={() => abrir({ tipo: 'revocar', d })}><Prohibit size={15} /></IconoAccion>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TablaDesplazable>
        )}

        {total > 0 && !error && (
          <CardSection className="flex flex-wrap items-center justify-between gap-2 border-t text-xs text-muted-foreground">
            <span>{total.toLocaleString('es')} {total === 1 ? 'fila' : 'filas'}{cargando ? ' · cargando…' : ''}</span>
            {paginas > 1 && (
              <span className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={pagina <= 1 || cargando} onClick={() => setPagina((p) => p - 1)}>Anterior</Button>
                {pagina} / {paginas}
                <Button variant="outline" size="sm" disabled={pagina >= paginas || cargando} onClick={() => setPagina((p) => p + 1)}>Siguiente</Button>
              </span>
            )}
          </CardSection>
        )}
      </Card>

      {/* Barra de acciones en bloque (en solo lectura no hay nada que hacer en bloque) */}
      {elegidas.size > 0 && !soloLectura && (
        // Con avisos (toasts) a la vista, la barra sube por encima de ellos: si no, los
        // avisos tapaban sus botones.
        <div className="sticky z-30 flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-card px-4 py-3 shadow-lg transition-[bottom]"
          style={{ bottom: toasts.length ? 16 + Math.min(toasts.length, 3) * 92 : 16 }}>
          <span className="text-sm font-semibold">{elegidas.size} {elegidas.size === 1 ? 'elegida' : 'elegidas'}</span>
          <button type="button" className="text-xs text-muted-foreground underline hover:text-foreground" onClick={() => setElegidas(new Set())}>Quitar selección</button>
          <div className="ml-auto flex flex-wrap gap-2">
            {pestana === 'pendientes' && (
              <>
                {administra && (
                  <Button variant="outline" size="sm" disabled={trabajando} onClick={() => abrir({ tipo: 'rechazar', ids: [...elegidas].map(Number) })}>
                    <XCircle size={14} className="mr-1.5" /> Rechazar ({elegidas.size})
                  </Button>
                )}
                {/* Sin DNI no se emite: las que no lo tienen se quedan fuera, y se dice. */}
                {elegidasSinDni > 0 && (
                  <span className="self-center text-xs font-medium text-destructive" role="status">
                    {elegidasConDni.length === 0 && elegidasEsperando.length === 0
                      ? 'Ninguna tiene DNI: ponlo para poder emitir'
                      : `${elegidasSinDni} sin DNI ${elegidasSinDni === 1 ? 'se queda' : 'se quedan'} fuera (es obligatorio)`}
                  </span>
                )}
                {/* #791: lo que espera al alumno tampoco se emite en lote, y se dice. */}
                {elegidasEsperando.length > 0 && (
                  <span className="self-center text-xs font-medium text-muted-foreground" role="status" data-fuera="esperando">
                    {textoFueraPorConfirmacion(fueraPorConfirmacion)}
                  </span>
                )}
                                {/* #954: sin el temario revisado tampoco, y se dice. */}
                {elegidasSinTemario > 0 && (
                  <span className="self-center text-xs font-medium text-muted-foreground" role="status" data-fuera="sin-temario">
                    {textoSinTemario(elegidasSinTemario)}
                  </span>
                )}
                                <Button size="sm" disabled={trabajando || elegidasListas.length === 0}
                  title={elegidasListas.length > 0 ? undefined
                    : elegidasSinTemario > 0 ? TITULO_REVISAR_TEMARIO
                      : elegidasSinDni > 0 ? TITULO_SIN_DNI : 'Esperan al alumno: se podrán emitir cuando conteste o venza el plazo.'}
                  onClick={() => setDialogo({ tipo: 'aprobarEmitir', ids: elegidasListas, sinDni: elegidasSinDni, esperando: fueraPorConfirmacion, sinTemario: elegidasSinTemario })}>
                  <SealCheck size={14} className="mr-1.5" />
                  {trabajando && lote ? `Emitiendo ${lote.hechas} de ${lote.total}…` : `Aprobar y emitir (${elegidasListas.length})`}
                </Button>
              </>
            )}
            {pestana === 'rechazados' && administra && (
              <Button size="sm" variant="secondary" disabled={trabajando} onClick={() => setDialogo({ tipo: 'avisoRechazo', ids: [...elegidas].map(Number) })}>
                <Envelope size={14} className="mr-1.5" /> Enviar aviso de rechazo ({elegidas.size})
              </Button>
            )}
            {pestana === 'enviados' && (
              <>
                {/* #1201: lo que no se puede enviar se queda fuera del lote, y se dice cuántos y por qué. */}
                {textoFueraDelEnvio && (
                  <span className="self-center text-xs font-medium text-muted-foreground" role="status" data-fuera="envio">
                    {textoFueraDelEnvio}
                  </span>
                )}
                {enviablesDeMas && (
                  <span className="self-center text-xs font-medium text-destructive" role="status">
                    Máximo {TOPE_ENVIO_LOTE} por vez
                  </span>
                )}
                <Button size="sm" disabled={trabajando || enviables.length === 0 || enviablesDeMas}
                  title={enviables.length === 0
                    ? 'Ninguno de los elegidos se puede enviar en lote: el motivo, al lado. Para reenviar uno, «Reenviar» en su fila.'
                    : enviablesDeMas ? `Máximo ${TOPE_ENVIO_LOTE} por vez: quita algunos de la selección.` : undefined}
                  onClick={() => abrir({ tipo: 'avisos', exps: enviables, reenvio: false, lote: true, omitidos: textoMotivos(fueraDelEnvio) })}>
                  <PaperPlaneTilt size={14} className="mr-1.5" />
                  {trabajando && lote ? `Enviando ${lote.hechas} de ${lote.total}…` : `Enviar al alumno (${enviables.length})`}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Confirmaciones */}
      {/* #629: pasar a Pendientes a quien no ha terminado, solo confirmándolo. */}
      <ConfirmDialog
        open={!!confirmarPedir}
        title="Pasar a pendientes sin terminar"
        message={confirmarPedir && (
          <>
            {confirmarPedir.mensaje}
            <span className="mt-2 block">Quedará en Pendientes, por decidir, como si lo hubiera pedido el alumno. Queda a tu nombre.</span>
          </>
        )}
        confirmLabel="Pasar a pendientes"
        tone="warning"
        loading={pidiendo !== null}
        onCancel={() => setConfirmarPedir(null)}
        onConfirm={() => {
          const x = confirmarPedir;
          setConfirmarPedir(null);
          if (x) void pasarAPendientes(x.c, true);
        }}
      />
      <ConfirmDialog
        open={dialogo?.tipo === 'aprobarEmitir' || dialogo?.tipo === 'emitir'}
        title={dialogo?.tipo === 'aprobarEmitir' ? `Aprobar y emitir ${dialogo.ids.length}` : dialogo?.tipo === 'emitir' ? `Emitir ${dialogo.ids.length}` : ''}
        message={
          <>
            {dialogo?.tipo === 'aprobarEmitir' ? 'Se aprueban y se emite su diploma en Certifex con el nombre que escribió cada alumno. ' : 'Se emite el diploma de lo ya aprobado. '}
            <strong>No se avisa al alumno</strong>: el diploma queda pendiente de aviso hasta que revises el PDF y lo envíes. Cada diploma gasta un número de expediente en un registro que no se borra. Queda a tu nombre.
            {(dialogo?.tipo === 'aprobarEmitir' || dialogo?.tipo === 'emitir') && !!dialogo.sinDni && (
              <strong className="mt-2 block text-destructive">
                {dialogo.sinDni} sin DNI no {dialogo.sinDni === 1 ? 'entra' : 'entran'}: el DNI es obligatorio en el diploma. Pónselo y emítelo después.
              </strong>
            )}
            {/* #791: lo que espera al alumno se queda fuera del lote, y se dice aquí también. */}
            {dialogo?.tipo === 'aprobarEmitir' && !!dialogo.esperando?.alumno && (
              <strong className="mt-2 block text-foreground" data-fuera="esperando">
                {textoFueraPorConfirmacion({ alumno: dialogo.esperando.alumno, sinPasar: 0 })}. Se podrá emitir cuando conteste o venza el plazo.
              </strong>
            )}
            {dialogo?.tipo === 'aprobarEmitir' && !!dialogo.esperando?.sinPasar && (
              <strong className="mt-2 block text-foreground" data-fuera="sin-pasar">
                {textoFueraPorConfirmacion({ alumno: 0, sinPasar: dialogo.esperando.sinPasar })}. Pasa sus datos antes de emitir.
              </strong>
            )}
            {dialogo?.tipo === 'aprobarEmitir' && !!dialogo.sinTemario && (
              <strong className="mt-2 block text-foreground" data-fuera="sin-temario">
                {textoSinTemario(dialogo.sinTemario)}. Revísalo y emítelo después.
              </strong>
            )}
            {/* #351, prevención: lo que saldría «Con lo de Moodle», dicho antes y con «Editar» a mano. */}
            {(dialogo?.tipo === 'aprobarEmitir' || dialogo?.tipo === 'emitir') && (() => {
              const { noSeEmitiran, sinTemario: moodle } = avisosDeTemario(dialogo.ids);
              const bloqueadas = noSeEmitiran.length > 0 && (
                <div className="mt-3 rounded-md border border-destructive/30 bg-destructive-soft px-3 py-2 text-foreground" role="note">
                  <p className="flex items-start gap-1.5 font-semibold text-destructive-soft-foreground">
                    <Warning size={16} className="mt-0.5 flex-none" />
                    {noSeEmitiran.length === 1 ? 'No se emitirá' : `${noSeEmitiran.length} no se emitirán`}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {noSeEmitiran.length === 1 ? 'Tiene' : 'Tienen'} datos revisados a mano y con ellos no sale el programa (el motivo, junto al nombre).
                    Revísalo con «Editar»: elige la formación o escribe el temario.
                  </p>
                  <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
                    {noSeEmitiran.slice(0, 5).map((c) => (
                      <li key={c.matriculaId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate">{nombre(c.matriculaId)} · {c.curso.nombre}{c.programaCrm?.motivo ? ` · ${c.programaCrm.motivo}` : ''}</span>
                        <Button type="button" size="sm" variant="outline" onClick={() => { setDialogo(null); setEditando(c); }}
                          aria-label={`Editar los datos de ${nombre(c.matriculaId)} antes de emitir`}>
                          <NotePencil size={14} className="mr-1.5" /> Editar
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {noSeEmitiran.length > 5 && <p className="mt-1 text-xs text-muted-foreground">y {noSeEmitiran.length - 5} más.</p>}
                </div>
              );
              if (!moodle.length) return bloqueadas || null;
              const uno = moodle.length === 1;
              const deMoodle = moodle.every(esDeMoodle);
              return (
                <>
                {bloqueadas}
                <div className="mt-3 rounded-md border border-border bg-warning-soft/40 px-3 py-2 text-foreground" role="note">
                  <p className="flex items-start gap-1.5 font-semibold">
                    <Warning size={16} className="mt-0.5 flex-none text-warning-soft-foreground" />
                    {deMoodle
                      ? (uno ? 'Saldrá «Con lo de Moodle»' : `${moodle.length} saldrán «Con lo de Moodle»`)
                      : (uno ? 'Saldrá sin el temario oficial' : `${moodle.length} saldrán sin el temario oficial`)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {uno ? 'No tiene' : 'No tienen'} el temario de la formación vendida: {deMoodle
                      ? 'el diploma llevaría las actividades del curso de Moodle en su lugar.'
                      : 'el diploma llevaría las actividades del curso de Moodle o, si no viene de Moodle, ningún módulo.'}
                    {' '}Si no es lo que quieres, elige la formación con «Editar» antes de emitir.
                  </p>
                  <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
                    {moodle.slice(0, 5).map((c) => (
                      <li key={c.matriculaId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate">{nombre(c.matriculaId)} · {c.curso.nombre}</span>
                        <Button type="button" size="sm" variant="outline" onClick={() => { setDialogo(null); setEditando(c); }}
                          aria-label={`Editar los datos de ${nombre(c.matriculaId)} antes de emitir`}>
                          <NotePencil size={14} className="mr-1.5" /> Editar
                        </Button>
                      </li>
                    ))}
                  </ul>
                  {moodle.length > 5 && <p className="mt-1 text-xs text-muted-foreground">y {moodle.length - 5} más.</p>}
                </div>
                </>
              );
            })()}
            {/* #954: lo que se imprimirá, a la vista, y «He revisado el temario» para poder emitir. */}
            {(dialogo?.tipo === 'aprobarEmitir' || dialogo?.tipo === 'emitir') && (
              <>
                <TemarioQueSeImprime filas={filasDe(dialogo.ids)} nombre={nombre} esDeMoodle={esDeMoodle} />
                <CasillaTemarioRevisado marcada={temarioRevisado} alCambiar={setTemarioRevisado} />
              </>
            )}
          </>
        }
        confirmLabel="Emitir"
        tone="warning"
        loading={trabajando}
        confirmDisabled={!temarioRevisado}
        onCancel={() => setDialogo(null)}
        onConfirm={() => {
          const d = dialogo;
          setDialogo(null);
          if (d?.tipo === 'aprobarEmitir') void aprobarEmitir(d.ids);
          else if (d?.tipo === 'emitir') void emitir(d.ids);
        }}
      />
      <ConfirmDialog
        open={dialogo?.tipo === 'avisos'}
        title={dialogo?.tipo === 'avisos'
          ? (dialogo.exps.length === 1
            ? (dialogo.reenvio ? 'Reenviar el diploma al alumno' : 'Enviar el diploma al alumno')
            : `${dialogo.reenvio ? 'Enviar o reenviar' : 'Enviar'} ${dialogo.exps.length} diplomas a sus alumnos`)
          : ''}
        message={dialogo?.tipo === 'avisos' && dialogo.fuera
          ? <>Este diploma se emitió <strong>fuera del CRM</strong> y nadie lo tiene pendiente de enviar. Si lo reenvías, sale un correo al alumno con su diploma en PDF y el enlace de verificación. Queda registrado a tu nombre.</>
          : (
            <>
              Sale un correo a cada alumno con su diploma en PDF y el enlace de verificación. Hazlo después de comprobar el PDF. Queda registrado a tu nombre.
              {/* #1201: lo que se quedó fuera del lote, también aquí. */}
              {dialogo?.tipo === 'avisos' && dialogo.omitidos && (
                <span className="mt-2 block" data-fuera="envio-dialogo">Se quedan fuera, y no se les manda nada: {dialogo.omitidos}.</span>
              )}
            </>
          )}
        confirmLabel={dialogo?.tipo === 'avisos' && dialogo.reenvio ? 'Reenviar' : 'Enviar'}
        tone={dialogo?.tipo === 'avisos' && dialogo.fuera ? 'warning' : 'info'}
        loading={trabajando}
        onCancel={() => setDialogo(null)}
        onConfirm={() => {
          const d = dialogo;
          setDialogo(null);
          if (d?.tipo === 'avisos') void (d.lote ? enviarEnLote(d.exps) : enviarAvisos(d.exps, d.reenvio));
        }}
      />
      <ConfirmDialog
        open={dialogo?.tipo === 'avisoRechazo'}
        title={dialogo?.tipo === 'avisoRechazo' ? (dialogo.ids.length === 1 ? 'Enviar el aviso de rechazo' : `Enviar ${dialogo.ids.length} avisos de rechazo`) : ''}
        message="Sale un correo a cada alumno con el motivo del rechazo, para que pueda corregirlo y volver a pedirlo. Queda registrado a tu nombre."
        confirmLabel="Enviar aviso"
        tone="warning"
        loading={trabajando}
        onCancel={() => setDialogo(null)}
        onConfirm={() => {
          const d = dialogo;
          setDialogo(null);
          if (d?.tipo === 'avisoRechazo') void avisarRechazo(d.ids);
        }}
      />
      {/* Rechazar y revocar: el diálogo no se cierra hasta que el servidor dice que sí. */}
      <PromptDialog
        open={dialogo?.tipo === 'rechazar'}
        title={dialogo?.tipo === 'rechazar' ? (dialogo.ids.length === 1 ? `Rechazar a ${nombre(dialogo.ids[0])}` : `Rechazar ${dialogo.ids.length} solicitudes`) : ''}
        message="El motivo es obligatorio: es lo que leerá el alumno si apruebas el aviso de rechazo. Rechazar no le avisa."
        label="Motivo del rechazo"
        placeholder="Ej.: el nombre no coincide con el de la matrícula, falta el trabajo final…"
        confirmLabel="Rechazar"
        multiline
        minLength={MOTIVO_MIN}
        maxLength={MOTIVO_MAX}
        error={dialogo?.tipo === 'rechazar' ? errorDialogo : null}
        loading={trabajando}
        onCancel={() => !trabajando && setDialogo(null)}
        onConfirm={(motivo: string) => {
          if (dialogo?.tipo === 'rechazar') void rechazar(dialogo.ids, motivo.trim());
        }}
      />
      <PromptDialog
        open={dialogo?.tipo === 'revocar'}
        title={dialogo?.tipo === 'revocar' ? `Revocar ${dialogo.d.nexpediente}` : ''}
        message={<>La verificación pública pasará a decir «revocado», con este motivo. No se avisa al alumno. <strong>Si solo está mal el nombre, corrígelo</strong>: no hace falta revocar.</>}
        label="Motivo de la revocación"
        placeholder="Ej.: se emitió por error, la matrícula se anuló…"
        confirmLabel="Revocar"
        multiline
        minLength={MOTIVO_MIN}
        maxLength={MOTIVO_MAX}
        error={dialogo?.tipo === 'revocar' ? errorDialogo : null}
        loading={trabajando}
        onCancel={() => !trabajando && setDialogo(null)}
        onConfirm={(motivo: string) => {
          if (dialogo?.tipo === 'revocar') void revocar(dialogo.d, motivo.trim());
        }}
      />
      {/* #351: revertir. El diálogo no se cierra hasta que el servidor dice que sí. */}
      <PromptDialog
        open={dialogo?.tipo === 'revertir'}
        title={dialogo?.tipo === 'revertir' ? `Revertir ${dialogo.nexpediente}` : ''}
        message={dialogo?.tipo === 'revertir' ? (
          <>
            <strong>El número {dialogo.nexpediente} se anula</strong>: deja de valer en la verificación pública, su PDF ya no se puede
            enviar, y no se vuelve a usar. {dialogo.quien} vuelve a «Aprobados sin diploma», donde{' '}
            {soloLectura ? 'quien emite diplomas puede' : 'puedes'} corregir la formación y el programa con «Editar» y emitirlo de nuevo:{' '}
            <strong>saldrá con otro número</strong>. No se avisa al alumno.
          </>
        ) : ''}
        label="Motivo (queda registrado con el número anulado)"
        placeholder="Ej.: se emitió con las actividades de Moodle, no con el temario oficial"
        confirmLabel="Revertir"
        multiline
        minLength={MOTIVO_MIN}
        maxLength={MOTIVO_MAX}
        error={dialogo?.tipo === 'revertir' ? errorDialogo : null}
        loading={trabajando}
        onCancel={() => !trabajando && setDialogo(null)}
        onConfirm={(motivo: string) => {
          if (dialogo?.tipo === 'revertir') void revertir(dialogo.nexpediente, motivo.trim());
        }}
      />
      {dialogo?.tipo === 'corregir' && (
        <DialogoCorregir
          d={dialogo.d}
          campo={dialogo.campo}
          ocupado={trabajando}
          error={errorDialogo}
          alCancelar={() => !trabajando && setDialogo(null)}
          alConfirmar={(valor, motivo) => { void corregir(dialogo.d, dialogo.campo, valor, motivo); }}
        />
      )}

      {creandoNuevo && campus && (
        <DialogoNuevoDiploma
          campus={campusDelNuevo(campus)}
          alCerrar={() => setCreandoNuevo(false)}
          alCrear={(r) => {
            setCreandoNuevo(false);
            toast(r.avisoDni
              ? { title: r.yaExistia ? 'Ya estaba creado, sin DNI' : 'Diploma creado, sin DNI', description: `${r.nombre} · ${r.curso}. ${r.avisoDni}`, variant: 'destructive' }
              : {
                title: r.yaExistia ? 'Ya estaba creado' : 'Diploma creado',
                description: `${r.nombre} · ${r.curso}. ${r.vinculadaMoodle ? 'Va sobre su matrícula de Moodle: saldrá con sus datos de Moodle. ' : ''}Está en «Por decidir»: apruébalo y emítelo cuando quieras.`,
              });
            irA('pendientes');
            recargar();
          }}
        />
      )}

      {editando && (
        <DialogoEditar
          c={editando}
          puedeSincronizar={administra}
          pedirTemario
          alCambiarFirma={() => { firmaCambiada.current = true; }}
          alCerrar={() => {
            setEditando(null);
            if (firmaCambiada.current) { firmaCambiada.current = false; recargar(); }
          }}
          alGuardar={(fila) => {
            setEditando(null);
            toast({ title: 'Datos revisados', description: `${fila.solicitud?.nombre || nombre(fila.matriculaId)}: «Aprobar y emitir» usará lo que has guardado.` });
            recargar();
          }}
        />
      )}

      {visor && (
        <VisorPdf
          d={visor.d}
          version={versiones[visor.d.nexpediente]}
          alCerrar={cerrarFicha}
          alEnviar={visor.enviable && !soloLectura ? () => { const exp = visor.d.nexpediente; cerrarFicha(); setDialogo({ tipo: 'avisos', exps: [exp], reenvio: false }); } : undefined}
          sinImprenta={!administra}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── bloques

/** Lo emitido que espera a que alguien vea el PDF y lo envíe al alumno. */
function BloquePorAvisar({ filas, nombreCampus, elegidas, alternar, todas, ocupado, verPdf, enviar, soloLectura = false, revertir, motivoSinRevertir = null }: {
  filas: Solicitud[];
  nombreCampus: (codigo: string) => string;
  elegidas: Set<string>;
  alternar: (k: string) => void;
  todas: () => void;
  ocupado: boolean;
  verPdf: (c: Solicitud) => void;
  enviar: (exps: string[]) => void;
  /** Solo ver el PDF: el envío al alumno es de administración (#223). */
  soloLectura?: boolean;
  /** #351: con «Diplomas (Certifex) · Revertir diplomas». Sin él, no hay botón. */
  revertir?: (c: Solicitud) => void;
  /** Por qué no se puede revertir ahora (Certifex sin su 0045, comprobando…); null = se puede. */
  motivoSinRevertir?: string | null;
}) {
  const marcadas = filas.filter((c) => elegidas.has(c.nexpediente!)).map((c) => c.nexpediente!);
  return (
    <div className="border-b border-border bg-warning-soft/30">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <div>
          <h3 className="text-sm font-semibold">Emitidos, falta enviarlos al alumno ({filas.length})</h3>
          <p className="text-xs text-muted-foreground">
            {soloLectura
              ? 'Administración revisa el PDF de cada uno y lo envía al alumno.'
              : 'Revisa el PDF de cada uno; el correo sale solo cuando pulsas «Enviar».'}
          </p>
        </div>
        {marcadas.length > 0 && !soloLectura && (
          <Button size="sm" disabled={ocupado} onClick={() => enviar(marcadas)}>
            <PaperPlaneTilt size={14} className="mr-1.5" /> Enviar {marcadas.length} al alumno
          </Button>
        )}
      </div>
      <TablaDesplazable>
        <table className="mt-2 w-full min-w-[860px] text-sm">
          <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr className="border-b border-border">
              {!soloLectura && <th className="w-10 px-4 py-2 text-left"><Casilla id="diplomas-aviso-todas" etiqueta="Elegir todos los pendientes de aviso" marcada={marcadas.length === filas.length} alCambiar={todas} /></th>}
              <Th className={soloLectura ? 'pl-4' : undefined}>Nombre en el diploma</Th>
              <Th>Formación</Th>
              <Th>Nº de expediente</Th>
              <Th>Emitido</Th>
              <Th className={cn('pr-4 text-right', ACCIONES_TH)}>Acciones</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filas.map((c) => {
              const k = c.nexpediente!;
              return (
                <tr key={k} className="align-top">
                  {!soloLectura && <td className="px-4 py-2.5"><Casilla id={`diplomas-aviso-${k}`} etiqueta={`Elegir ${k}`} marcada={elegidas.has(k)} alCambiar={() => alternar(k)} /></td>}
                  <td className={cn('px-2 py-2.5', soloLectura && 'pl-4')}>
                    <div className="max-w-[260px] truncate font-semibold">{c.diploma?.alumno ?? c.solicitud?.nombre}</div>
                    <div className="max-w-[260px] truncate text-xs text-muted-foreground">{c.titular.email || 'sin correo'}</div>
                  </td>
                  <td className="px-2 py-2.5">
                    <div className="max-w-[240px] truncate" title={c.curso.nombre}>{c.curso.nombre}</div>
                    <div className="text-xs text-muted-foreground">{nombreCampus(c.centro)}</div>
                    {c.programa
                      ? <Modulos programa={c.programa} rotulo={`Programa del CRM · ${resumenPrograma(c.programa)}`} />
                      : <div className="mt-1"><Etiqueta tono="neutral">Con lo de Moodle</Etiqueta></div>}
                  </td>
                  <td className="px-2 py-2.5 font-mono text-[11px] text-primary">{k}</td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-xs">{fecha(c.diploma?.emitidoEn)}</td>
                  <td className={cn('px-2 py-2.5 pr-4', accionesTd())}>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => verPdf(c)}><FilePdf size={14} className="mr-1.5" /> Ver PDF</Button>
                      {!soloLectura && <Button size="sm" disabled={ocupado} onClick={() => enviar([k])}><PaperPlaneTilt size={14} className="mr-1.5" /> Enviar diploma al alumno</Button>}
                      {/* #351: solo lo emitido desde el CRM (lo emitido fuera no se revierte desde aquí). */}
                      {revertir && c.diploma && delCrm(c.diploma) && c.diploma.revertibleAqui !== false && !c.diploma.entregado && (
                        <Button size="sm" variant="outline" disabled={ocupado || !!motivoSinRevertir}
                          title={motivoSinRevertir ?? 'Anular este número para corregirlo y volver a emitirlo (saldrá con otro número)'}
                          aria-label={`Revertir ${k}`}
                          onClick={() => revertir(c)}>
                          <ArrowCounterClockwise size={14} className="mr-1.5" /> Revertir
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TablaDesplazable>
    </div>
  );
}

// ── Revisar antes de aprobar ─────────────────────────────────────

type ModuloForm = { titulo: string; horas: string };
type ProgramaForm = { horas: string; modulos: ModuloForm[] };

const aForm = (p: ProgramaOficial | null | undefined): ProgramaForm => ({
  horas: p?.horas ? String(p.horas) : '',
  modulos: (p?.modulos ?? []).map((m) => ({ titulo: m.titulo, horas: m.horas != null ? String(m.horas) : '' })),
});

/** Los mismos límites que Certifex: si el programa no cabe, no se guarda. */
function deForm(f: ProgramaForm): { programa: ProgramaOficial | null; error: string | null } {
  const entero = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : NaN);
  let horas: number | null = null;
  if (f.horas.trim()) {
    horas = entero(f.horas);
    if (!Number.isInteger(horas) || horas < 1 || horas > 5000) return { programa: null, error: 'Las horas totales van de 1 a 5.000 (número entero).' };
  }
  if (f.modulos.length > 100) return { programa: null, error: 'Como mucho 100 módulos.' };
  const modulos: ProgramaOficial['modulos'] = [];
  for (const [i, m] of f.modulos.entries()) {
    const titulo = m.titulo.replace(/\s+/g, ' ').trim();
    if (!titulo || titulo.length > 300) return { programa: null, error: `El módulo ${i + 1} necesita un título (hasta 300 caracteres).` };
    // Sin horas por módulo (Diego, 22/10/2026: «no hay horas por módulos, sino en general»):
    // las horas van solo en «Horas totales».
    modulos.push({ titulo });
  }
  if (horas == null && modulos.length === 0) return { programa: null, error: 'Pon las horas totales o al menos un módulo.' };
  return { programa: { ...(horas != null ? { horas } : {}), modulos }, error: null };
}

const mismoPrograma = (a: ProgramaOficial | null | undefined, b: ProgramaOficial | null | undefined) => {
  const n = (p: ProgramaOficial | null | undefined) => (p
    ? JSON.stringify({ horas: p.horas ?? null, modulos: p.modulos.map((m) => m.titulo) })
    : null);
  return n(a) === n(b);
};
const normalizarNombre = (t: string) => t.replace(/\s+/g, ' ').trim();
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * «Revisar datos antes de aprobar»: con qué se trabaja para verificar al alumno y qué
 * se imprimirá. El nombre se guarda en Certifex (es quien imprime); el correo del CRM,
 * la formación vendida y el programa, en el CRM. Solo antes de emitir: después, Corregir.
 */
/** Un prospecto o cliente del proyecto del campus, tal y como lo da la búsqueda. */
/**
 * «Nuevo diploma»: a quién se le puede hacer (24/11, Diego: «varias personas no aparecen
 * para emitir los certificados»). La lista de Prospectos esconde a los CLIENTES (los que
 * tienen alguna venta), que son justo los que se diploman, y el correo solo buscaba los
 * «convertidos». Ahora: primero los clientes del campus y luego el resto, por nombre,
 * correo o teléfono, sin repetir a nadie. Cada uno, según lo que deja ver su alcance.
 */
export async function buscarParaDiploma(proyectoId: number, q: string): Promise<ClienteLite[]> {
  const s = encodeURIComponent(q);
  const [clientes, todos] = await Promise.all([
    client.get(`/leads?projectId=${proyectoId}&search=${s}&conConversion=true&limit=10`),
    client.get(`/leads?projectId=${proyectoId}&search=${s}&includeConverted=true&limit=10`),
  ]);
  const vistos = new Set<number>();
  const out: ClienteLite[] = [];
  for (const c of [...((clientes as { data?: ClienteLite[] }).data ?? []), ...((todos as { data?: ClienteLite[] }).data ?? [])]) {
    if (vistos.has(c.id)) continue;
    vistos.add(c.id);
    out.push(c);
  }
  return out.slice(0, 10);
}

export interface ClienteLite { id: number; nombre: string | null; email: string | null; telefono?: string | null }

/** El nombre de la ficha, sin lo que no puede ir en un diploma (paréntesis, cifras, símbolos). */
const nombreParaDiploma = (n: string | null | undefined) => (n ?? '').replace(/[()[\]{}0-9_@#*]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * «Nuevo diploma» (Diego, 19/10: «Academia IA está sin Moodle, así que tiene que crear el
 * diploma desde 0, seleccionando el cliente; igual para los demás»). Campus, cliente (de ese
 * campus), formación del catálogo y el nombre que se imprimirá. Crea la solicitud en
 * Certifex: queda en «Por decidir» para aprobarla y emitirla como las de Moodle.
 */
/** Lo que llega ya puesto al abrirlo desde la ficha del cliente (10/12/2026). */
export interface NuevoDiplomaInicial { centro: string; cliente: ClienteLite; productoId?: number | null }

export function DialogoNuevoDiploma({ campus, alCerrar, alCrear, inicial = null }: {
  campus: CampusCertifex[]; alCerrar: () => void; inicial?: NuevoDiplomaInicial | null;
  alCrear: (r: { matriculaId: number; yaExistia: boolean; curso: string; nombre: string; vinculadaMoodle?: boolean; avisoDni?: string | null }) => void;
}) {
  const [centro, setCentro] = useState(inicial?.centro ?? (campus.length === 1 ? campus[0]!.codigo : ''));
  const [catalogo, setCatalogo] = useState<CatalogoDelCampus | null>(null);
  const [errorCatalogo, setErrorCatalogo] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [resultados, setResultados] = useState<ClienteLite[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [cliente, setCliente] = useState<ClienteLite | null>(inicial?.cliente ?? null);
  const [producto, setProducto] = useState(inicial?.productoId ? String(inicial.productoId) : '');
  const [nombreD, setNombreD] = useState(inicial?.cliente ? nombreParaDiploma(inicial.cliente.nombre) : '');
  // Lo que vino de la ficha no se borra al cargar el catálogo de su campus (sí si se cambia de campus).
  const conservarInicial = useRef(!!inicial);
  // El DNI que se imprimirá: obligatorio (Diego, 20/10), como en «Revisar datos».
  const [dniD, setDniD] = useState('');
  const [tipoD, setTipoD] = useState('DNI');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // El catálogo (y el proyecto del CRM) del campus elegido.
  useEffect(() => {
    setCatalogo(null); setErrorCatalogo(null); setResultados([]);
    if (conservarInicial.current) conservarInicial.current = false;
    else { setCliente(null); setProducto(''); }
    if (!centro) return;
    let vivo = true;
    diplomasApi.formaciones(centro)
      .then((r) => { if (vivo) setCatalogo(r.data); })
      .catch((e) => { if (vivo) setErrorCatalogo((e as Error).message); });
    return () => { vivo = false; };
  }, [centro]);

  // Buscar al cliente en el proyecto del campus: por nombre, teléfono o correo.
  const proyectoId = catalogo?.proyecto?.id ?? null;
  useEffect(() => {
    const q = busqueda.trim();
    if (!proyectoId || q.length < 2 || cliente) { setResultados([]); return; }
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await buscarParaDiploma(proyectoId, q);
        if (vivo) setResultados(r);
      } catch { if (vivo) setResultados([]); }
      finally { if (vivo) setBuscando(false); }
    }, 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [busqueda, proyectoId, cliente]);

  const elegirCliente = (c: ClienteLite) => {
    setCliente(c);
    setResultados([]);
    // El nombre impreso arranca con el de la ficha (sin lo que no puede ir en un diploma).
    setNombreD(nombreParaDiploma(c.nombre));
  };

  const errorNombre = !cliente ? null : !nombreD.trim() ? 'Falta el nombre: es el que se imprimirá en el diploma.' : !nombreValido(nombreD) ? MSG_NOMBRE : null;
  const dniN = normalizarDni(dniD);
  const errorDni = !cliente ? null : !dniN ? MSG_FALTA_DNI : errorDeDni(dniN);
  const sinCorreo = !!cliente && !(cliente.email ?? '').trim();
  const listo = !creando && !!centro && !!cliente && !sinCorreo && !!producto && !errorNombre && !errorDni;

  const ref = useRef<HTMLFormElement>(null);
  useModalAccesible(ref, { onClose: () => !creando && alCerrar(), bloqueado: creando });

  async function crear() {
    if (!listo || !cliente) return;
    setCreando(true);
    setError(null);
    try {
      const r = await diplomasApi.nuevo({ centro, leadId: cliente.id, productoId: Number(producto), nombre: nombreValido(nombreD) ?? undefined, dni: dniN, ...(tipoD !== 'DNI' ? { tipoDocumento: tipoD } : {}) });
      alCrear(r.data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreando(false);
    }
  }

  const campo = 'mt-1 h-10 w-full rounded-md border border-border bg-muted/30 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40';
  const formaciones = (catalogo?.formaciones ?? []).filter((f) => f.activa).concat((catalogo?.formaciones ?? []).filter((f) => !f.activa));
  const elegida = formaciones.find((f) => String(f.id) === producto) ?? null;

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !creando && alCerrar()} />
        <form
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby="nuevo-diploma-titulo"
          onSubmit={(e) => { e.preventDefault(); void crear(); }}
          className="relative flex max-h-[100dvh] w-full max-w-xl flex-col border border-border bg-card sm:max-h-[92vh] sm:rounded-lg"
        >
          <div className="flex items-start gap-3 border-b border-border px-5 pb-3 pt-5">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Certificate size={20} /></div>
            <div className="min-w-0 flex-1">
              <h2 id="nuevo-diploma-titulo" className="text-base font-semibold">Nuevo diploma</h2>
              <p className="mt-1 text-sm text-muted-foreground">Para un cliente que no pide el diploma desde Moodle. Quedará en «Por decidir» para aprobarlo y emitirlo.</p>
            </div>
            <button type="button" onClick={alCerrar} disabled={creando} aria-label="Cerrar" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Campus</span>
              <Select<string> value={centro} onChange={setCentro} ariaLabel="Campus" className="mt-1 w-full"
                options={[{ value: '', label: 'Elige el campus' }, ...campus.map((c) => ({ value: c.codigo, label: c.nombre }))]} />
              {errorCatalogo && <span className="mt-1 block text-xs text-destructive" role="alert">{errorCatalogo}</span>}
              {catalogo && !catalogo.proyecto && <span className="mt-1 block text-xs text-destructive" role="alert">{catalogo.motivo || 'Ese campus no tiene proyecto en el CRM.'}</span>}
            </label>

            <div className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Cliente</span>
              {cliente ? (
                <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">{cliente.nombre || 'Sin nombre'}</div>
                    <div className="truncate text-xs text-muted-foreground">{cliente.email || 'sin correo'}{cliente.telefono ? ` · ${cliente.telefono}` : ''}</div>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { setCliente(null); setBusqueda(''); }} disabled={creando}>Cambiar</Button>
                </div>
              ) : (
                <>
                  <input data-autofocus value={busqueda} onChange={(e) => setBusqueda(e.target.value)} disabled={!proyectoId} aria-label="Buscar cliente"
                    placeholder={proyectoId ? 'Busca por nombre, teléfono o correo…' : 'Elige antes el campus'} className={campo} />
                  {buscando && <span className="mt-1 block text-xs text-muted-foreground">Buscando…</span>}
                  {resultados.length > 0 && (
                    <ul className="mt-1 max-h-56 overflow-y-auto rounded-md border border-border" role="listbox" aria-label="Clientes encontrados">
                      {resultados.map((c) => (
                        <li key={c.id}>
                          <button type="button" role="option" aria-selected="false" onClick={() => elegirCliente(c)}
                            className="block w-full px-3 py-2 text-left hover:bg-muted focus:bg-muted focus:outline-none">
                            <span className="block truncate text-sm text-foreground">{c.nombre || 'Sin nombre'}</span>
                            <span className="block truncate text-xs text-muted-foreground">{c.email || 'sin correo'}{c.telefono ? ` · ${c.telefono}` : ''}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!buscando && busqueda.trim().length >= 2 && resultados.length === 0 && proyectoId && (
                    <span className="mt-1 block text-xs text-muted-foreground">Nadie con eso en {catalogo?.proyecto?.nombre}. Si no está, créalo antes como prospecto.</span>
                  )}
                </>
              )}
              {sinCorreo && <span className="mt-1 block text-xs text-destructive" role="alert">Este cliente no tiene correo: añádelo en su ficha para poder enviarle el diploma.</span>}
            </div>

            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Formación</span>
              <SearchableSelect value={producto} onChange={setProducto} ariaLabel="Formación" placeholder="Buscar formación…" allLabel="Elige la formación"
                className="mt-1 w-full" options={formaciones.map((f) => ({ value: String(f.id), label: [f.nombre, f.horas ? `${miles(f.horas)} h` : null, f.activa ? null : 'inactiva'].filter(Boolean).join(' · ') }))} />
              {elegida && (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {elegida.modulos.length ? `${elegida.modulos.length} módulos` : 'Sin módulos en el catálogo: podrás añadirlos con «Editar» antes de aprobar'}
                  {elegida.horas ? ` · ${miles(elegida.horas)} h` : ''}
                </span>
              )}
            </label>

            {cliente && (
              <label className="block text-sm">
                <span className="text-xs font-medium text-muted-foreground">Nombre para el diploma</span>
                <input value={nombreD} onChange={(e) => setNombreD(e.target.value)} maxLength={160} aria-invalid={!!errorNombre} className={campo} />
                {errorNombre && <span className="mt-0.5 block text-xs text-destructive" role="alert">{errorNombre}</span>}
              </label>
            )}

            {cliente && (
              <label className="block text-sm">
                <span className="text-xs font-medium text-muted-foreground">Documento de identidad (obligatorio)</span>
                <span className="flex gap-2">
                  <SelectorTipoDocumento valor={tipoD} alCambiar={setTipoD} className={campo} />
                  <input value={dniD} onChange={(e) => setDniD(e.target.value)} maxLength={30} placeholder="Ej.: 12345678Z" aria-invalid={!!errorDni} aria-required="true"
                    aria-label="Número del documento" autoComplete="off" className={cn(campo, 'uppercase')} />
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">Se imprime en el diploma junto al nombre, con su tipo delante (por ejemplo, «CURP …»). Sin él no se puede emitir.</span>
                {errorDni && <span className="mt-0.5 block text-xs text-destructive" role="alert">{errorDni}</span>}
              </label>
            )}

            {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
            <Button type="button" variant="outline" onClick={alCerrar} disabled={creando}>Cancelar</Button>
            <Button type="submit" disabled={!listo}>{creando ? 'Creando…' : 'Crear diploma'}</Button>
          </div>
        </form>
      </div>
    </Portal>
  );
}

/** Los espacios de un texto, como los deja el servidor: uno entre palabras y ninguno en los bordes. */
const espacios = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * «Revisar datos antes de aprobar». También desde Certificaciones › Emisiones (#351,
 * prevención), donde puede no haber solicitud: entonces el nombre no se toca aquí (es el de la
 * solicitud, que vive en Certifex; sin ella sale el de Moodle) y no bloquea guardar el resto.
 */
export function DialogoEditar({ c, alCerrar, alGuardar, alCambiarFirma, puedeSincronizar = true, pedirTemario = false }: {
  c: Solicitud; alCerrar: () => void; alGuardar: (fila: Solicitud) => void;
  /**
   * #954 (desde Diplomas): si el temario no está revisado, se dice arriba qué hacer para
   * poder aprobar, con «Es esta formación» para dar por buena la que el CRM encontró sola.
   */
  pedirTemario?: boolean;
  /**
   * «Sincronizar módulos con el producto» escribe en el catálogo: es de administración.
   * Quien solo emite (22/10/2026) revisa y edita el programa, pero no toca el catálogo.
   */
  puedeSincronizar?: boolean;
  /** La firma se guarda al subirla: el panel recarga al cerrar aunque no se pulse «Guardar». */
  alCambiarFirma?: () => void;
}) {
  const ed = c.edicion ?? null;
  const [catalogo, setCatalogo] = useState<CatalogoDelCampus | null>(null);
  const [errorCatalogo, setErrorCatalogo] = useState<string | null>(null);
  const [nombreD, setNombreD] = useState(c.solicitud?.nombre ?? '');
  // El DNI que se imprimirá (Carlos, 20/10): hasta que llegue de la admisión, a mano.
  const [dniD, setDniD] = useState(c.titular.dni ?? '');
  const [tipoD, setTipoD] = useState(c.titular.tipoDocumento || 'DNI');
  const [correo, setCorreo] = useState(ed?.emailCrm ?? '');
  // El título que se imprimirá (#1124): el cambiado a mano o, si no, el nombre del curso.
  const [tituloD, setTituloD] = useState(ed?.tituloEditado ?? c.curso.nombre ?? '');
  const [producto, setProducto] = useState(ed?.productoId ? String(ed.productoId) : '');
  // `tocado`: el programa es el escrito a mano. Si no, se imprime el del catálogo.
  const [tocado, setTocado] = useState(!!ed?.programaEditado);
  const [form, setForm] = useState<ProgramaForm>(aForm(ed?.programaEditado ?? c.programaCrm?.programa));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // «Sincronizar con el producto» (12/10): los módulos de la página del curso.
  const [sincronizando, setSincronizando] = useState(false);
  const [avisoTemario, setAvisoTemario] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    diplomasApi.formaciones(c.centro)
      .then((r) => { if (vivo) setCatalogo(r.data); })
      .catch((e) => { if (vivo) setErrorCatalogo((e as Error).message); });
    return () => { vivo = false; };
  }, [c.centro]);

  // El programa «del catálogo» de lo elegido: el de esa formación, o el automático.
  const automatico = c.programaCrm?.auto ?? (c.programaCrm && !c.programaCrm.editado && !c.programaCrm.elegida ? c.programaCrm : null);
  const baseDe = (sel: string): ProgramaOficial | null => {
    if (!sel) return automatico?.programa ?? null;
    const f = catalogo?.formaciones.find((x) => String(x.id) === sel);
    if (!f) return c.programaCrm?.formacion && String(c.programaCrm.formacion.id) === sel ? c.programaCrm.programa : null;
    return f.horas == null && f.modulos.length === 0 ? null : { ...(f.horas != null ? { horas: f.horas } : {}), modulos: f.modulos };
  };
  const base = baseDe(producto);

  const elegirFormacion = (sel: string) => {
    setProducto(sel);
    setAvisoTemario(null);
    if (!tocado) setForm(aForm(baseDe(sel)));
  };

  // La formación con la que se trabaja: la elegida o, en «Automática», la que encaja.
  const formacionActual = producto ? Number(producto) : (automatico?.formacion?.id ?? null);
  async function sincronizar() {
    if (!formacionActual || sincronizando) return;
    setSincronizando(true);
    setAvisoTemario(null);
    try {
      const r = (await diplomasApi.sincronizarTemario(c.centro, formacionActual)).data;
      const f = r.formacion;
      if (f) {
        setCatalogo((cat) => (cat ? { ...cat, formaciones: cat.formaciones.map((x) => (x.id === f.id ? f : x)) } : cat));
      }
      if (r.modulos > 0 && f) {
        // Se cargan en la lista para revisarlos: se pueden cambiar, quitar o añadir.
        const horas = form.horas.trim() || (f.horas != null ? String(f.horas) : '');
        setForm({ horas, modulos: f.modulos.map((m) => ({ titulo: m.titulo, horas: m.horas != null ? String(m.horas) : '' })) });
        setTocado(true);
        setAvisoTemario(`${r.modulos} módulos cargados de la página del curso${r.fuente ? ` (${new URL(r.fuente).hostname})` : ''}. Revísalos antes de guardar.`);
      } else {
        setAvisoTemario(r.motivo ?? 'No se encontraron módulos en la página del curso.');
      }
    } catch (e) {
      setAvisoTemario(`No se pudo sincronizar: ${(e as Error).message}`);
    } finally {
      setSincronizando(false);
    }
  }
  const cambiarForm = (fn: (f: ProgramaForm) => ProgramaForm) => { setForm(fn); setTocado(true); };
  const volverAlCatalogo = () => { setForm(aForm(base)); setTocado(false); };

  const revisado = c.solicitud?.revisado;
  const delAlumno = c.solicitud?.nombreAlumno ?? c.solicitud?.nombre ?? '';
  const nombreN = nombreValido(nombreD) ?? normalizarNombre(nombreD);
  const conSolicitud = !!c.solicitud;
  const errorNombre = !conSolicitud ? null : !nombreD.trim()
    ? 'Falta el nombre: es el que se imprimirá en el diploma.'
    : !nombreValido(nombreD) ? MSG_NOMBRE : null;
  const correoN = correo.trim().toLowerCase();
  const errorCorreo = conSolicitud && correoN && !CORREO.test(correoN) ? 'Ese correo no es válido.' : null;
  const prog = tocado ? deForm(form) : { programa: null, error: null };

  const dniN = normalizarDni(dniD);
  const errorDni = conSolicitud ? errorDeDni(dniN) : null;
  // Título del diploma (#1124): solo si este CRM ya lo manda a Certifex. Vacío o igual que el
  // curso es «sin cambiar»: sale el nombre del curso.
  const conTitulo = !!catalogo?.tituloAlEmitir;
  const delCurso = espacios(c.curso.nombre ?? '');
  const tituloN = espacios(tituloD);
  const tituloNuevo = tituloN && tituloN !== delCurso ? tituloN : null;
  const errorTitulo = conTitulo && tituloNuevo && (tituloNuevo.length < 3 || tituloNuevo.length > 300)
    ? 'El título del diploma tiene de 3 a 300 caracteres.' : null;


  const cambios: CambiosSolicitud = { matriculaId: c.matriculaId };
  if (conSolicitud && nombreN !== normalizarNombre(c.solicitud?.nombre ?? '')) cambios.nombre = nombreN;
  // Sin solicitud (desde Emisiones, #351) solo se elige la formación y su programa: ni el DNI ni
  // el correo se cambian desde aquí (el servidor tampoco lo admite).
  if (conSolicitud && dniN !== (c.titular.dni ?? '').toUpperCase()) cambios.dni = dniN || null;
  if (conSolicitud && tipoD !== (c.titular.tipoDocumento || 'DNI')) cambios.tipoDocumento = tipoD === 'DNI' ? null : tipoD;
  if (conSolicitud && correoN !== (ed?.emailCrm ?? '')) cambios.emailCrm = correoN || null;
  const productoN = producto ? Number(producto) : null;
  if (productoN !== (ed?.productoId ?? null)) cambios.productoId = productoN;
  if (tocado && prog.programa && !mismoPrograma(prog.programa, ed?.programaEditado)) cambios.programa = prog.programa;
  if (!tocado && ed?.programaEditado) cambios.programa = null;
  if (conTitulo && tituloNuevo !== (ed?.tituloEditado ?? null)) cambios.titulo = tituloNuevo;
  const hayCambios = Object.keys(cambios).length > 1;
  // Sin solicitud (desde Emisiones), el servidor la busca en su campus: se le dice cuál.
  const envio: CambiosSolicitud = conSolicitud ? cambios
    : { ...cambios, centro: c.centro, ...(c.titular.email ? { q: c.titular.email } : {}) };
  const listo = !guardando && hayCambios && !errorNombre && !errorDni && !errorCorreo && !errorTitulo && !prog.error;

  // Con cambios sin guardar, Escape, el fondo o «Cancelar» preguntan antes de descartar.
  const [preguntar, setPreguntar] = useState(false);
  const intentarCerrar = () => {
    if (guardando) return;
    if (hayCambios) setPreguntar(true);
    else alCerrar();
  };
  const ref = useRef<HTMLFormElement>(null);
  useModalAccesible(ref, { onClose: intentarCerrar, bloqueado: guardando });

  async function guardar() {
    if (!listo) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await diplomasApi.editar(envio);
      alGuardar(r.data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  const campo = 'mt-1 h-10 w-full rounded-md border border-border bg-muted/30 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40';
  const opciones = [
    { value: '', label: 'Automática (la que encaje con el curso)' },
    ...(catalogo?.formaciones ?? []).map((f) => ({
      value: String(f.id),
      label: [f.nombre, f.horas ? `${miles(f.horas)} h` : null, f.modulos.length ? `${f.modulos.length} módulos` : null, f.activa ? null : 'inactiva'].filter(Boolean).join(' · '),
    })),
  ];

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={intentarCerrar} />
        <form
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby="editar-titulo"
          onSubmit={(e) => { e.preventDefault(); void guardar(); }}
          className="relative flex max-h-[100dvh] w-full max-w-2xl flex-col border border-border bg-card sm:max-h-[92vh] sm:rounded-lg"
        >
          <div className="flex items-start gap-3 border-b border-border px-5 pb-3 pt-5">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><NotePencil size={20} /></div>
            <div className="min-w-0 flex-1">
              <h2 id="editar-titulo" className="text-base font-semibold">Revisar datos antes de aprobar</h2>
              <p className="mt-1 truncate text-sm text-muted-foreground" title={`${c.curso.nombre} · ${c.centro}`}>{c.curso.nombre} · {c.centro}</p>
            </div>
            <button type="button" onClick={intentarCerrar} disabled={guardando} aria-label="Cerrar" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Nombre: vive en Certifex, que es quien lo imprime. Sin solicitud, el de Moodle. */}
            {!conSolicitud ? (
              <p className="text-sm">
                <span className="block text-xs font-medium text-muted-foreground">Nombre para el diploma</span>
                <span className="text-foreground">{c.titular.nombre || '—'}</span>
                <span className="mt-1 block text-xs text-muted-foreground">El alumno no ha pedido el diploma: sale el nombre de Moodle. Para revisarlo, pásalo a Pendientes.</span>
                <span className="mt-2 block text-xs font-medium text-muted-foreground">Documento de identidad</span>
                <span className="text-foreground">{c.titular.dni ? `${c.titular.tipoDocumento || 'DNI'} ${c.titular.dni}` : '—'}</span>
                <span className="mt-1 block text-xs text-muted-foreground">Aquí solo se elige la formación vendida y su programa.</span>
              </p>
            ) : (
            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Nombre para el diploma</span>
              <input data-autofocus value={nombreD} onChange={(e) => setNombreD(e.target.value)} maxLength={160} aria-invalid={!!errorNombre} className={campo} />
              <span className="mt-1 block text-xs text-muted-foreground">Lo escribió el alumno: <span className="text-foreground">{delAlumno || '—'}</span></span>
              {revisado && <span className="mt-0.5 block text-xs text-muted-foreground">Revisado por {revisado.por} el {fechaHora(revisado.en)}</span>}
              {errorNombre && <span className="mt-0.5 block text-xs text-destructive" role="alert">{errorNombre}</span>}
            </label>
            )}

            {/* DNI: vive en Certifex, en el alumno, y se imprime junto al nombre (Carlos, 20/10).
                Sin solicitud (desde Emisiones, #351) solo se elige la formación y su programa. */}
            {conSolicitud && (<>
            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Documento de identidad (obligatorio)</span>
              <span className="flex gap-2">
                <SelectorTipoDocumento valor={tipoD} alCambiar={setTipoD} className={campo} />
                <input value={dniD} onChange={(e) => setDniD(e.target.value)} maxLength={30} placeholder="Ej.: 12345678Z" aria-invalid={!!errorDni}
                  aria-label="Número del documento" autoComplete="off" className={cn(campo, 'uppercase')} />
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Se imprime en el diploma junto al nombre, con su tipo delante (por ejemplo, «CURP …» si es de México). Es obligatorio: sin él no se puede aprobar ni emitir.
              </span>
              {!dniN && (
                <span className="mt-0.5 block text-xs font-medium text-destructive" role="status">
                  {c.titular.dni ? 'Si lo quitas, no se podrá emitir el diploma.' : 'Todavía no lo tiene: escríbelo para poder emitir.'}
                </span>
              )}
              {errorDni && <span className="mt-0.5 block text-xs text-destructive" role="alert">{errorDni}</span>}
            </label>

            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Correo del alumno en el CRM</span>
              <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} maxLength={254} placeholder={c.titular.email || 'correo@ejemplo.com'} aria-invalid={!!errorCorreo} className={campo} />
              <span className="mt-1 block text-xs text-muted-foreground">
                Sirve para encontrar su venta y su estado de pago. Déjalo vacío para usar el de Moodle{c.titular.email ? ` (${c.titular.email})` : ''}.
              </span>
              {errorCorreo && <span className="mt-0.5 block text-xs text-destructive">{errorCorreo}</span>}
            </label>
            </>)}

            {/* #954: sin el temario revisado no se puede aprobar. Se dice qué hacer. */}
            {pedirTemario && !temarioValidado(c) && (
              <div role="note" data-temario="sin-revisar" className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">
                <p className="flex items-start gap-1.5 font-semibold">
                  <BookOpenText size={16} className="mt-0.5 flex-none" aria-hidden="true" /> Revisa el temario antes de aprobar
                </p>
                <p className="mt-1 text-xs">
                  Mira la formación y los módulos de «Programa a imprimir»: es lo que saldrá en el diploma.
                  {producto || tocado
                    ? ' Cuando estén bien, pulsa «Guardar»: con eso queda revisado.'
                    : automatico?.formacion
                      ? ' Si la formación es la buena, pulsa «Es esta formación»; si no, elige la vendida o escribe los módulos. Después, «Guardar».'
                      : ' Elige la formación vendida o escribe los módulos. Después, «Guardar».'}
                </p>
                {automatico?.formacion && !producto && !tocado && (
                  <Button type="button" size="sm" variant="outline" className="mt-2" disabled={!catalogo}
                    onClick={() => elegirFormacion(String(automatico.formacion!.id))}>
                    <CheckCircle size={14} className="mr-1.5" /> Es esta formación: {automatico.formacion.nombre}
                  </Button>
                )}
              </div>
            )}

            {conTitulo && (
            <label className="block text-sm">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Título del diploma</span>
                {tituloNuevo && <Etiqueta tono="info">Cambiado a mano</Etiqueta>}
              </span>
              <input value={tituloD} onChange={(e) => setTituloD(e.target.value)} maxLength={300} aria-invalid={!!errorTitulo}
                placeholder={delCurso || 'Nombre de la formación'} className={campo} />
              <span className="mt-1 block text-xs text-muted-foreground">
                Es lo que se imprime como titulación. Sin cambiarlo, sale el nombre del curso{delCurso ? <>: <span className="text-foreground">{delCurso}</span></> : ''}.
              </span>
              {tituloNuevo && (
                <button type="button" onClick={() => setTituloD(delCurso)} className="mt-1 text-xs font-medium text-primary hover:underline">
                  Volver al nombre del curso
                </button>
              )}
              {errorTitulo && <span className="mt-0.5 block text-xs text-destructive" role="alert">{errorTitulo}</span>}
            </label>
            )}

            <div className="text-sm">
              <span className="text-xs font-medium text-muted-foreground">Formación vendida</span>
              <Select<string> value={producto} onChange={elegirFormacion} ariaLabel="Formación vendida" className="mt-1 w-full" options={opciones} disabled={!catalogo} />
              <span className="mt-1 block text-xs text-muted-foreground">
                {errorCatalogo ? `No se pudo cargar el catálogo: ${errorCatalogo}`
                  : !catalogo ? 'Cargando el catálogo…'
                    : catalogo.motivo ? catalogo.motivo
                      : producto ? `Del catálogo de ${catalogo.proyecto?.nombre}, aunque no se llame como el curso.`
                        : automatico?.formacion ? `Ahora encaja: ${automatico.formacion.nombre}.`
                          : automatico?.motivo ?? 'La que el alumno compró y se llame como el curso de Moodle.'}
                {correoN !== (ed?.emailCrm ?? '') && !producto ? ' Con otro correo, la automática se recalcula al guardar.' : ''}
              </span>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {puedeSincronizar && (
                <Button type="button" size="sm" variant="outline" onClick={() => void sincronizar()}
                  disabled={!formacionActual || sincronizando || !catalogo} aria-busy={sincronizando}
                  title={formacionActual ? 'Lee los módulos de la página del curso y los guarda en el catálogo' : 'Elige antes la formación vendida'}>
                  <ArrowClockwise size={14} className={cn('mr-1.5', sincronizando && 'animate-spin')} />
                  {sincronizando ? 'Sincronizando…' : 'Sincronizar módulos con el producto'}
                </Button>
                )}
                {avisoTemario && <span className="text-xs text-muted-foreground" role="status">{avisoTemario}</span>}
              </div>
            </div>

            {/* Programa a imprimir: el del catálogo o uno escrito a mano. */}
            <fieldset className="min-w-0 rounded-md border border-border p-3 [min-inline-size:0]">
              <legend className="px-1 text-xs font-medium text-muted-foreground">Programa a imprimir</legend>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs">
                  {tocado
                    ? <Etiqueta tono="info">Editado a mano: es lo que se imprimirá</Etiqueta>
                    : base ? <Etiqueta tono="success">Del catálogo del CRM</Etiqueta>
                      : <Etiqueta tono="warning">Sin programa del CRM: escríbelo o se usará lo de Moodle</Etiqueta>}
                </span>
                {tocado && (
                  <Button type="button" size="sm" variant="ghost" onClick={volverAlCatalogo}>
                    <ArrowCounterClockwise size={14} className="mr-1.5" /> Volver al del catálogo
                  </Button>
                )}
              </div>
              <label className="block text-sm">
                <span className="text-xs font-medium text-muted-foreground">Horas totales</span>
                <input inputMode="numeric" value={form.horas} onChange={(e) => cambiarForm((f) => ({ ...f, horas: e.target.value }))} placeholder="Ej.: 1500"
                  className={cn(campo, 'block w-36')} aria-label="Horas totales" />
              </label>
              <div className="mt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Módulos ({form.modulos.length})</span>
                </div>
                {form.modulos.length === 0 ? (
                  esDeMoodle(c)
                    ? <p className="mt-1 text-xs text-muted-foreground" role="status">Sin módulos en el catálogo: saldrán los del curso de Moodle. Si escribes alguno, mandan los tuyos.</p>
                    : <p className="mt-1 text-xs font-medium text-destructive" role="status">
                        Sin módulos: el diploma saldría sin temario. Sincronízalos con el producto o escríbelos con «Añadir módulo».
                      </p>
                ) : (
                  <ol className="mt-1 space-y-1.5">
                    {form.modulos.map((m, i) => (
                      <li key={i} className="flex min-w-0 items-center gap-2">
                        <span className="w-6 flex-none text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                        <input value={m.titulo} maxLength={300} aria-label={`Título del módulo ${i + 1}`} placeholder="Título del módulo"
                          onChange={(e) => cambiarForm((f) => ({ ...f, modulos: f.modulos.map((x, j) => (j === i ? { ...x, titulo: e.target.value } : x)) }))}
                          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-muted/30 px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
                        <IconoAccion etiqueta={`Quitar el módulo ${i + 1}`} peligro onClick={() => cambiarForm((f) => ({ ...f, modulos: f.modulos.filter((_, j) => j !== i) }))}>
                          <Trash size={14} />
                        </IconoAccion>
                      </li>
                    ))}
                  </ol>
                )}
                <Button type="button" size="sm" variant="outline" className="mt-2" disabled={form.modulos.length >= 100}
                  onClick={() => cambiarForm((f) => ({ ...f, modulos: [...f.modulos, { titulo: '', horas: '' }] }))}>
                  <Plus size={14} className="mr-1.5" /> Añadir módulo
                </Button>
              </div>
              {prog.error && <p className="mt-2 text-xs text-destructive">{prog.error}</p>}
            </fieldset>

            {/* La firma del alumno no va en el diploma (Diego, 20/10): sin bloque ni subida. */}
            {FIRMA_EN_DIPLOMA && <FirmaDelAlumnoBloque c={c} alCambiar={() => alCambiarFirma?.()} />}

            {ed?.por && (
              <p className="text-xs text-muted-foreground">Correo, formación o programa revisados por {ed.por} el {fechaHora(ed.en)}.</p>
            )}
            {error && (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">{error}</div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/20 p-4">
            <span className="mr-auto text-xs text-muted-foreground">No se avisa al alumno. Queda a tu nombre.</span>
            <button type="button" onClick={intentarCerrar} disabled={guardando} className="inline-flex h-9 items-center rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-muted">Cancelar</button>
            <button type="submit" disabled={!listo} className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
      <ConfirmDialog
        open={preguntar}
        title="¿Descartar los cambios?"
        message="Has cambiado datos de esta solicitud y no los has guardado. Si sales, se pierden."
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        tone="warning"
        onCancel={() => setPreguntar(false)}
        onConfirm={() => { setPreguntar(false); alCerrar(); }}
      />
    </Portal>
  );
}

/** Lo que se puede corregir de un diploma ya emitido (Certifex: `/api/crm/v1/corregir`). */
type CampoCorregible = 'alumno_nombre' | 'titulacion';

/** El título del diploma: hasta 300 caracteres, como Certifex. */
export const MAX_TITULO = 300;
/** El título como lo guarda el servidor: sin espacios de más. */
export const limpiarTitulo = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * Corregir el nombre o el título (Diego, 10/12/2026): mismo número y mismo QR, con motivo.
 * El nombre, con la regla de Certifex (nombre y apellido, solo letras, de 3 a 160); el título,
 * hasta 300 caracteres; el motivo, de 3 a 500. Si el servidor dice que no (p. ej. «Es el mismo
 * valor…»), el diálogo sigue abierto con lo escrito.
 */
export function DialogoCorregir({ d, campo = 'alumno_nombre', ocupado, error, alCancelar, alConfirmar }: {
  d: Pick<Diploma, 'nexpediente' | 'alumno' | 'titulacion'>; campo?: CampoCorregible; ocupado: boolean; error: string | null;
  alCancelar: () => void; alConfirmar: (valor: string, motivo: string) => void;
}) {
  const esTitulo = campo === 'titulacion';
  const actual = (esTitulo ? d.titulacion : d.alumno) ?? '';
  const [valor, setValor] = useState(actual);
  const [motivo, setMotivo] = useState('');
  const ref = useRef<HTMLFormElement>(null);
  useModalAccesible(ref, { onClose: alCancelar, bloqueado: ocupado });
  const limpio = esTitulo ? (limpiarTitulo(valor) || null) : nombreValido(valor);
  const errorValor = esTitulo
    ? (!valor.trim() ? 'Falta el título.' : limpiarTitulo(valor).length > MAX_TITULO ? `El título no puede pasar de ${MAX_TITULO} caracteres.` : limpio === limpiarTitulo(actual) ? 'Es el mismo título que ya tiene.' : null)
    : (!valor.trim() ? 'Falta el nombre.' : !limpio ? MSG_NOMBRE : limpio === actual.trim() ? 'Es el mismo nombre que ya tiene.' : null);
  const m = motivo.trim();
  const errorMotivo = m && m.length < MOTIVO_MIN ? `Escribe al menos ${MOTIVO_MIN} caracteres.` : null;
  const listo = !ocupado && !errorValor && m.length >= MOTIVO_MIN && m.length <= MOTIVO_MAX;
  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={alCancelar} />
        <form
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby="corregir-titulo"
          onSubmit={(e) => { e.preventDefault(); if (listo && limpio) alConfirmar(limpio, m); }}
          className="relative flex w-full max-w-md flex-col border border-border bg-card sm:rounded-lg"
        >
          <div className="space-y-3 px-5 pb-3 pt-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">{esTitulo ? <TextT size={20} /> : <PencilSimple size={20} />}</div>
              <div className="min-w-0 flex-1">
                <h2 id="corregir-titulo" className="text-base font-semibold">{esTitulo ? 'Corregir el título' : 'Corregir el nombre'}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="font-mono text-xs">{d.nexpediente}</span>. Mismo número y mismo QR; queda registrado quién, cuándo y por qué. No se avisa al alumno.
                </p>
              </div>
              <button type="button" onClick={alCancelar} disabled={ocupado} aria-label="Cerrar" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
            </div>
            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">{esTitulo ? 'Título correcto (el que se imprime en el diploma)' : 'Nombre correcto'}</span>
              {esTitulo ? (
                <textarea data-autofocus value={valor} onChange={(e) => setValor(e.target.value)} rows={3} maxLength={MAX_TITULO + 20} aria-invalid={!!errorValor}
                  className="mt-1 w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
              ) : (
                <input data-autofocus value={valor} onChange={(e) => setValor(e.target.value)} maxLength={160} aria-invalid={!!errorValor}
                  className="mt-1 h-10 w-full rounded-md border border-border bg-muted/30 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
              )}
              {errorValor && valor !== actual && <span className="mt-0.5 block text-xs text-destructive">{errorValor}</span>}
              {esTitulo && <span className="mt-0.5 block text-right text-xs tabular-nums text-muted-foreground">{limpiarTitulo(valor).length}/{MAX_TITULO}</span>}
            </label>
            <label className="block text-sm">
              <span className="text-xs font-medium text-muted-foreground">Motivo (obligatorio)</span>
              <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={MOTIVO_MAX} aria-invalid={!!errorMotivo}
                placeholder={esTitulo ? 'Ej.: el curso cambió de nombre, faltaba «Máster en»…' : 'Ej.: faltaba una tilde, el segundo apellido estaba mal…'}
                className="mt-1 w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
              <span className="mt-0.5 flex justify-between gap-2 text-xs">
                <span className={errorMotivo ? 'text-destructive' : 'text-muted-foreground'}>{errorMotivo || (!m ? `Mínimo ${MOTIVO_MIN} caracteres.` : '')}</span>
                <span className="tabular-nums text-muted-foreground">{motivo.length}/{MOTIVO_MAX}</span>
              </span>
            </label>
            {error && <div role="alert" className="rounded-md border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">{error}</div>}
          </div>
          <div className="flex justify-end gap-2 border-t border-border bg-muted/20 p-4">
            <button type="button" onClick={alCancelar} disabled={ocupado} className="inline-flex h-9 items-center rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-muted">Cancelar</button>
            <button type="submit" disabled={!listo} className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {ocupado ? 'Procesando…' : 'Corregir'}
            </button>
          </div>
        </form>
      </div>
    </Portal>
  );
}

/** El PDF del diploma, traído por el servidor del CRM (Certifex no se deja incrustar). */
function VisorPdf({ d, version, alCerrar, alEnviar, sinImprenta = false }: {
  d: Pick<Diploma, 'nexpediente' | 'alumno' | 'titulacion' | 'centro' | 'diplomaUrl' | 'imprenta'>;
  version?: number;
  alCerrar: () => void;
  alEnviar?: () => void;
  /**
   * Quien no es de administración —solo ve Diplomas (#223) o solo emite (22/10/2026)—:
   * el digital sí; el A3 de imprenta es de administración.
   */
  sinImprenta?: boolean;
}) {
  const [pdf, setPdf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useModalAccesible(ref, { onClose: alCerrar });
  useEffect(() => {
    let url: string | null = null;
    let vivo = true;
    emisionesApi.diploma(d.nexpediente, version)
      .then((b) => { if (vivo) { url = URL.createObjectURL(b); setPdf(url); } })
      .catch((e) => { if (vivo) setError((e as Error).message); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [d.nexpediente, version]);
  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[70] flex items-center justify-center bg-black/50 sm:p-4" onClick={alCerrar}>
        <div ref={ref} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="visor-titulo"
          className="flex h-[100dvh] w-full max-w-4xl flex-col overflow-hidden border border-border bg-card shadow-2xl sm:h-auto sm:max-h-[94vh] sm:rounded-lg">
          {/* En móvil, el nombre arriba a lo ancho y los botones debajo: antes se apretaban en una línea. */}
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground">{d.centro} · <span className="break-all font-mono">{d.nexpediente}</span></p>
                <h2 id="visor-titulo" className="break-words text-base font-bold leading-snug">{d.alumno}</h2>
                <p className="break-words text-xs text-muted-foreground">{d.titulacion}</p>
              </div>
              <button type="button" onClick={alCerrar} aria-label="Cerrar" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground sm:order-last"><X size={16} weight="bold" /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              {pdf && (
                <>
                  <Button variant="outline" size="sm" asChild><a href={pdf} target="_blank" rel="noreferrer noopener"><ArrowSquareOut size={14} className="mr-1.5" /> Abrir</a></Button>
                  <Button variant="outline" size="sm" asChild><a href={pdf} download={`${d.nexpediente}.pdf`}><DownloadSimple size={14} className="mr-1.5" /> Descargar</a></Button>
                </>
              )}
              {d.imprenta && !sinImprenta && <BotonImprenta nexpediente={d.nexpediente} />}
              {alEnviar && <Button size="sm" disabled={!pdf} onClick={alEnviar}><PaperPlaneTilt size={14} className="mr-1.5" /> Está bien: enviar al alumno</Button>}
            </div>
          </div>
          {/* Justificante del envío (05/11/2026): los correos del diploma según Brevo. */}
          <EnviosBrevo nexpediente={d.nexpediente} />
          <div className="flex-1 overflow-auto p-2 sm:p-4">
            {error ? (
              <div className="space-y-3 rounded-md border border-dashed border-border p-6 text-center">
                <p className="text-sm text-destructive">No se pudo traer el PDF: {error}</p>
                {d.diplomaUrl && (
                  <Button variant="outline" size="sm" asChild>
                    <a href={d.diplomaUrl} target="_blank" rel="noreferrer noopener"><ArrowSquareOut size={14} className="mr-1.5" /> Ver el diploma en Certifex</a>
                  </Button>
                )}
              </div>
            ) : pdf ? (
              <iframe title={`Diploma ${d.nexpediente}`} src={pdf} className="h-full min-h-[60vh] w-full rounded-md border border-border bg-muted sm:h-[70vh]" />
            ) : (
              <div className="h-[60vh] animate-pulse rounded-md bg-muted sm:h-[70vh]" />
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}

/**
 * El A3 de imprenta (#95 de Certifex). Al alumno le llega siempre el digital A4, que es el
 * que se ve en este visor; el A3 es solo para la imprenta. Generarlo tarda unos segundos,
 * así que el botón dice que está trabajando —también a un lector de pantalla— y no se
 * puede pulsar dos veces.
 */
function BotonImprenta({ nexpediente }: { nexpediente: string }) {
  const [bajando, setBajando] = useState(false);
  async function bajar() {
    if (bajando) return;
    setBajando(true);
    try {
      const { blob, nombre } = await emisionesApi.diplomaImprenta(nexpediente);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revocar en el mismo turno deja a algún navegador sin llegar a leer el blob.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      toast({ title: 'No se pudo bajar el A3', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setBajando(false);
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={bajar} disabled={bajando} aria-busy={bajando}
      title="Solo para la imprenta. Al alumno le llega el diploma digital A4.">
      <Printer size={14} className="mr-1.5" aria-hidden="true" />
      {bajando ? 'Generando el A3…' : 'PDF de imprenta (A3)'}
      <span className="sr-only"> (solo para la imprenta; al alumno le llega el digital A4)</span>
    </Button>
  );
}
