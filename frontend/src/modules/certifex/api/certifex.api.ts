import client, { API_BASE_URL, getAccessToken } from '@/shared/api/client';
import type { ConfirmacionDeDatos } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';

/** Una consulta que llega desde la web de Certifex (migración 173). */
export type EstadoConsulta = 'nueva' | 'en_curso' | 'resuelta' | 'spam';

export interface ConsultaCertifex {
  id: number;
  certifexId: number;
  tipo: 'centro' | 'consulta';
  nombre: string;
  email: string;
  telefono: string | null;
  organizacion: string | null;
  urlCampus: string | null;
  mensaje: string;
  idioma: string | null;
  estado: EstadoConsulta;
  notaInterna: string | null;
  atendidaPor: string | null;
  recibidaEn: string;
  creadaEnCertifex: string | null;
  updatedAt: string;
}

export interface Bandeja {
  filas: ConsultaCertifex[];
  total: number;
  pagina: number;
  limite: number;
  nuevas: number;
}

export const certifexApi = {
  listar: (f: { estado?: EstadoConsulta; tipo?: 'centro' | 'consulta'; pagina?: number } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, String(v));
    return client.get(`/certifex/consultas?${p.toString()}`) as Promise<{ success: boolean; data: Bandeja; error?: string }>;
  },
  actualizar: (id: number, b: { estado?: EstadoConsulta; notaInterna?: string | null }) =>
    client.patch(`/certifex/consultas/${id}`, b) as Promise<{ success: boolean; data: ConsultaCertifex; error?: string }>,
};

// --- Emisiones: el visto bueno y la emisión de títulos en Certifex ---
// El CRM habla con Certifex desde su servidor; aquí solo se llama al backend del CRM.

export type EstadoEmision = 'pendiente' | 'aprobada' | 'rechazada' | 'todas';

export interface ConexionCertifex {
  conectado: boolean;
  nombre?: string;
  centros?: string[];
  /** La web pública de Certifex: verificación y diploma de cada título. Null si no es pública. */
  urlPublica?: string | null;
  /**
   * ¿Los enlaces a Certifex abren desde fuera? Si no (una dirección local como 127.0.0.1),
   * los motivos, para avisar en el panel (Certifex#96).
   */
  direccionPublica?: { ok: boolean; motivos: string[] };
  error?: string;
}

/** Una matrícula de Certifex a decidir (o ya decidida). Contrato: docs/integracion-crm.md. */
export interface Candidato {
  /**
   * #351, prevención: el programa que se imprimiría si se emite ahora y lo revisado a mano.
   * Lo traen Diplomas y Emisiones en lo que no tiene título; sin el dato, no se sabe.
   */
  programaCrm?: ProgramaDelCrm | null;
  edicion?: EdicionSolicitud | null;
  /**
   * #351: la última vez que se revirtió su diploma (el número anulado, por qué, quién y
   * cuándo), o null. Lo traen «Aprobados sin diploma» y Emisiones, en lo que no tiene título.
   */
  revertido?: Revertido | null;
  matriculaId: number;
  centro: string;
  /** `dni`: el DNI / NIE / pasaporte que se imprime. Obligatorio para emitir (Diego, 20/10). */
  titular: { nombre: string | null; email: string | null; dni: string | null; tipoDocumento?: string | null };
  curso: { ref: number; nombre: string };
  notaFinal: number | null;
  umbral: number | null;
  completado: boolean | null;
  actividades: { total: number; calificadas: number };
  /**
   * Tareas entregadas / tareas que cuenta el plugin de Moodle: es lo que usa Certifex para
   * dar por terminado (#629). null si el campus aún no lo manda.
   */
  entregas?: { total: number; entregadas: number; en: string } | null;
  propuesto: boolean;
  nexpediente: string | null;
  /**
   * El alumno lo pidió desde Moodle (#272): cuándo y el nombre que escribió para el
   * diploma, que es el que se imprime. null si no lo pidió.
   */
  solicitud?: {
    en: string;
    /** El que se imprimirá: el revisado en el CRM, si lo está; si no, el del alumno. */
    nombre: string | null;
    /** Lo que escribió el alumno. */
    nombreAlumno?: string | null;
    /** Quién revisó el nombre desde el CRM, y cuándo. */
    revisado?: { por: string; en: string } | null;
  } | null;
  /** El programa oficial que mandó el CRM al emitir (horas y temario), si lo mandó. */
  programa?: ProgramaOficial | null;
  /**
   * Lo que el CRM sabe de ese correo, en los campus que ve quien mira: `null` si no
   * está en el CRM; sin el campo si el cruce falló (el listado sale igual).
   */
  crm?: EnElCrm | null;
  decision: {
    decision: 'aprobada' | 'rechazada';
    motivo: string | null;
    decididoPor: string;
    decididoEn: string;
    refExterna: string | null;
  } | null;
}

/** Un alumno de Certifex visto desde el CRM: sus fichas y lo que compró y pagó. */
export interface EnElCrm {
  leadId: number;
  fichas: number;
  ventas: number;
  vendido: number;
  cobrado: number;
  pendiente: number;
}

/** Recuentos de lo que hay que hacer: por decidir, listo para emitir, rechazado, emitido. */
export interface Recuentos {
  matriculados: number;
  porDecidir: number;
  aprobadasSinEmitir: number;
  rechazadas: number;
  emitidas: number;
}

/** Un campus de Certifex conectado a este CRM. */
export interface CampusCertifex extends Recuentos {
  codigo: string;
  nombre: string;
  moodleUrl: string | null;
  /** Ruta del logo en la web de Certifex (relativa a `urlPublica`). */
  logo: string | null;
  activo: boolean;
  cursos: number;
  /**
   * La salud del enlace con su Moodle: el plugin manda un latido diario desde su tarea
   * programada, que solo corre si el cron de Moodle funciona. Un Certifex antiguo no lo
   * manda: sin el campo, no se enseña nada.
   */
  salud?: SaludMoodle | null;
}

export interface SaludMoodle {
  /** ok · sin_latido (más de 36 h) · nunca (plugin anterior a 2.7.0 o cron que no ha corrido) · sin_moodle. */
  cron: 'ok' | 'sin_latido' | 'nunca' | 'sin_moodle';
  latidoEn: string | null;
  avisoEn?: string | null;
  plugin: string | null;
  moodle: string | null;
}

export interface CursoCertifex extends Recuentos {
  cursoRef: number;
  cursoNombre: string;
}

export interface PaginaCandidatos {
  filas: Candidato[];
  total: number;
  pagina: number;
  tam: number;
}

export interface ResultadoDecision { matriculaId: number | null; ok: boolean; error?: string; decision?: string; yaEmitida?: string }
export interface ResultadoEmision {
  matriculaId: number | null;
  ok: boolean;
  nexpediente?: string;
  yaExistia?: boolean;
  error?: string;
  /** 'emitir_bloqueado': sin DNI, o revisada a mano y sin programa; no se ha emitido. */
  fase?: string;
  /** Por qué se bloqueó: 'FALTA_DNI' (sin DNI, que es obligatorio) o 'DNI_SIN_COMPROBAR'. */
  codigo?: 'FALTA_DNI' | 'DNI_SIN_COMPROBAR' | string;
  /** Con programa del CRM: lo que se mandó. */
  programa?: { horas: number | null; modulos: number; formacion: string | null; editado?: boolean };
  /** Sin programa del CRM (se usó lo de Moodle): por qué. */
  sinPrograma?: string;
}

type R<T> = Promise<{ success: boolean; data: T; error?: string }>;

export const emisionesApi = {
  estado: () => client.get('/certifex/emisiones/estado') as R<ConexionCertifex>,
  centros: () => client.get('/certifex/emisiones/centros') as R<CampusCertifex[]>,
  cursos: (centro: string) => client.get(`/certifex/emisiones/cursos?centro=${encodeURIComponent(centro)}`) as R<CursoCertifex[]>,
  /** `conPrograma` (#351, prevención): que cada fila sin título traiga `programaCrm` y `edicion`. */
  listar: (f: { estado?: EstadoEmision; centro?: string; pagina?: number; curso?: number; q?: string; conPrograma?: boolean } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, k === 'conPrograma' ? '1' : String(v));
    return client.get(`/certifex/emisiones?${p.toString()}`) as R<PaginaCandidatos>;
  },
  decidir: (items: { matriculaId: number; decision: 'aprobada' | 'rechazada'; motivo?: string | null }[]) =>
    client.post('/certifex/emisiones/decisiones', { items }) as R<{ resultados: ResultadoDecision[] }>,
  emitir: (matriculaIds: number[]) =>
    client.post('/certifex/emisiones/emitir', { matriculaIds }) as R<{ resultados: ResultadoEmision[] }>,
  /** El logo de un campus, traído por el servidor del CRM para poder medir su brillo. */
  logo: async (ruta: string): Promise<Blob> => {
    const t = getAccessToken();
    const r = await fetch(`${API_BASE_URL}/certifex/emisiones/logo?ruta=${encodeURIComponent(ruta)}`, {
      credentials: 'include',
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    });
    if (!r.ok) throw new Error(`Error ${r.status}`);
    return r.blob();
  },
  /** El PDF del diploma, traído por el servidor del CRM (Certifex no se deja incrustar). */
  diploma: async (nexpediente: string, version?: number): Promise<Blob> => {
    const t = getAccessToken();
    // `version`: tras corregir un diploma, para no ver la copia de antes (el servidor la
    // deja en caché unos minutos).
    const v = version ? `?v=${version}` : '';
    const r = await fetch(`${API_BASE_URL}/certifex/emisiones/diploma/${encodeURIComponent(nexpediente)}${v}`, {
      credentials: 'include',
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d?.error || `Error ${r.status}`);
    }
    return r.blob();
  },
  /**
   * El A3 de imprenta de un diploma (#95 de Certifex). No es público: lo pide el servidor
   * del CRM con su clave. Devuelve el fichero y el nombre con el que guardarlo.
   */
  diplomaImprenta: async (nexpediente: string): Promise<{ blob: Blob; nombre: string }> => {
    const t = getAccessToken();
    const r = await fetch(`${API_BASE_URL}/certifex/emisiones/diploma/${encodeURIComponent(nexpediente)}?formato=imprenta`, {
      credentials: 'include',
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d?.error || `Error ${r.status}`);
    }
    return { blob: await r.blob(), nombre: `${nexpediente}-imprenta-A3.pdf` };
  },
};

// --- Diplomas (#272): lo que el alumno pide desde Moodle y los diplomas emitidos ---
// Emitir NO avisa al alumno: el correo sale solo cuando alguien lo aprueba aquí.

/** `revertidos` (#351): los números anulados al revertir, con quién, cuándo, por qué y el nuevo. */
export type PestanaDiplomas = 'pendientes' | 'terminados' | 'enviados' | 'rechazados' | 'revocados' | 'revertidos';
export type ResultadoAviso = 'enviado' | 'correo_apagado' | 'sin_correo' | 'error';
/** 'fuera': emitido fuera del CRM (desde Certifex, o los antiguos) y sin aviso. */
export type FiltroAviso = 'pendiente' | 'fuera' | 'enviado' | 'no_salio';

/** Horas y temario de la formación vendida, tal y como se imprimen en el diploma. */
export interface ProgramaOficial {
  horas?: number | null;
  modulos: { titulo: string; horas?: number | null }[];
}

/**
 * El programa que se imprimiría si se emite ahora: el de la formación que compró el
 * alumno en el CRM. `programa` null = se usará lo de Moodle, y `motivo` dice por qué.
 */
export interface ProgramaDelCrm {
  programa: ProgramaOficial | null;
  formacion: { id: number; nombre: string; numModulos: number | null } | null;
  motivo: string | null;
  /** El programa lo escribió alguien a mano («Editar»): se imprime eso. */
  editado?: boolean;
  /** La formación vendida se eligió a mano del catálogo. */
  elegida?: boolean;
  /** Con algo revisado a mano: lo que habría salido solo (la formación «Automática»). */
  auto?: { programa: ProgramaOficial | null; formacion: ProgramaDelCrm['formacion']; motivo: string | null };
}

/** Lo revisado a mano antes de aprobar (migración 230): con qué datos se trabaja. */
export interface EdicionSolicitud {
  /** El correo con el que se busca al alumno en el CRM, si no es el de Moodle. */
  emailCrm: string | null;
  /** La formación vendida, elegida del catálogo. */
  productoId: number | null;
  /** El programa a imprimir, escrito a mano. */
  programaEditado: ProgramaOficial | null;
  /** El título del diploma cambiado a mano (#1124). null = el nombre del curso. */
  tituloEditado?: string | null;
  por: string | null;
  en: string | null;
}

/** Una formación del catálogo del campus, para elegir la vendida. */
export interface FormacionCatalogo {
  id: number;
  nombre: string;
  activa: boolean;
  horas: number | null;
  numModulos: number | null;
  modulos: { titulo: string; horas?: number | null }[];
}

/** Lo que devuelve «Sincronizar con el producto»: la formación ya con sus módulos. */
export interface TemarioSincronizado {
  formacion: FormacionCatalogo | null;
  modulos: number;
  fuente: string | null;
  /** Por qué no se cargó nada (la página no separa el temario, no abre…). */
  motivo: string | null;
}

export interface CatalogoDelCampus {
  proyecto: { id: number; nombre: string } | null;
  /** Por qué no hay catálogo (el campus no casa con un proyecto del CRM). */
  motivo: string | null;
  formaciones: FormacionCatalogo[];
  /** Si el título del diploma se puede cambiar antes de emitir: si el Certifex conectado lo imprime (`titulacion` en su /yo, #1124). */
  tituloAlEmitir?: boolean;
}

/** «Editar»: null en un campo quita esa edición; sin el campo, no se toca. */
export interface CambiosSolicitud {
  matriculaId: number;
  nombre?: string;
  /** El DNI / NIE / pasaporte que se imprime en el diploma (vive en Certifex). null = quitarlo. */
  dni?: string | null;
  /** El tipo de documento que se imprime delante (CURP, Pasaporte…, 14/12). null = «DNI». */
  tipoDocumento?: string | null;
  emailCrm?: string | null;
  productoId?: number | null;
  programa?: ProgramaOficial | null;
  /** El título que se imprimirá (#1124). null o vacío = el nombre del curso. */
  titulo?: string | null;
  /**
   * #351: solo para encontrar una matrícula que no es una solicitud (desde Emisiones): su
   * campus y su correo acotan la búsqueda en Certifex. No se guardan.
   */
  centro?: string;
  q?: string;
}

/**
 * De dónde sale la firma del alumno que se imprimirá sobre «El interesado» (CRM #349):
 * la subida a mano en «Revisar datos», o la de su matrícula de admisión.
 */
export interface FirmaDelAlumno {
  origen: 'subida' | 'admision';
  por: string | null;
  en: string | null;
  /** La matrícula de admisión de la que sale (solo con origen «admision»). */
  matriculaCrm: number | null;
}

/** Una solicitud de diploma: un candidato de Certifex que lo pidió desde Moodle. */
export interface Solicitud extends Candidato {
  /**
   * Solo en Pendientes (#791): la confirmación de datos del diploma, si ya se le pidió al
   * alumno (en qué está). null = no se le ha pedido o la confirmación está apagada.
   */
  confirmacion?: ConfirmacionDeDatos | null;
  /** Solo sin diploma: el programa que se mandará al emitir. */
  programaCrm?: ProgramaDelCrm | null;
  /** Solo sin diploma: lo revisado a mano antes de aprobar. */
  edicion?: EdicionSolicitud | null;
  /** Solo sin diploma: la firma del alumno. null = no tiene; sin el campo = no se pudo mirar. */
  firma?: FirmaDelAlumno | null;
  /** El aviso de rechazo que ya se aprobó (solo en las rechazadas). */
  avisoRechazo?: { en: string; por: string; resultado: string } | null;
  /**
   * Solo en «Aprobados sin diploma» (#351): la última vez que se revirtió su diploma (el
   * número anulado, por qué, quién y cuándo), o null.
   */
  revertido?: Revertido | null;
  /** Solo en «por avisar»: el diploma emitido. */
  diploma?: Diploma | null;
}

/** Una reversión apuntada en el CRM (#351, migración 301). */
export interface Revertido {
  nexpediente: string;
  motivo: string;
  por: string;
  en: string;
}

export interface Diploma {
  nexpediente: string;
  centro: string;
  alumno: string;
  titulacion: string;
  cursoRef: number | null;
  emitidoEn: string | null;
  emitidaPor: string | null;
  revocada: boolean;
  revocacion: { en: string | null; motivo: string | null; por: string | null } | null;
  /**
   * #351: revertido antes de enviarlo (Certifex 0045). El número queda anulado; `sustituidaPor`
   * es el que salió al volver a emitir y `vigente`, el que vale hoy (si se revirtió más de una
   * vez, `sustituidaPor` también está anulado). Un Certifex anterior no los manda.
   */
  anulada?: boolean;
  /**
   * `cursoCerrado`: una credencial de esa persona y ese curso está revocada (revocar cierra el curso:
   * ya no se vuelve a emitir). `porEsteCrm`: lo revirtió este CRM. Un Certifex anterior no los manda.
   */
  anulacion?: { en: string | null; motivo: string | null; por: string | null; porEsteCrm?: boolean; sustituidaPor: string | null; vigente?: string | null; cursoCerrado?: boolean } | null;
  /** Null si Certifex no tiene dirección pública (`sinEnlaces` en la lista dice por qué). */
  verificarUrl: string | null;
  diplomaUrl: string | null;
  /** `porNombre`: el nombre en el CRM de quien lo aprobó (`por` es «correo (CRM …)»). */
  aviso: { resultado: ResultadoAviso; en: string; por: string; porNombre?: string | null } | null;
  /** El correo del alumno, al que Certifex manda el diploma (05/11/2026). Null si no se sabe. */
  titularEmail?: string | null;
  /**
   * #1201: Certifex tiene su matrícula y el alumno NO tiene correo (false también si no se sabe).
   * No entra en «Enviar al alumno» en lote.
   */
  sinCorreo?: boolean;
  /**
   * #351: entregado para Certifex (aviso aprobado, haya salido o no, o correo enviado desde su
   * panel). Lo entregado no se revierte. Un Certifex anterior no lo manda.
   */
  entregado?: boolean;
  /** Lo emitió este CRM («persona (CRM …)»). Lo emitido fuera no está «pendiente de aviso». */
  emitidoEnCrm?: boolean;
  /**
   * #351: este CRM lo puede revertir (lo emitió él, según Certifex: con dos CRM en un campus, cada
   * uno lo suyo). Solo decide «Revertir»; «Enviar» sigue con `emitidoEnCrm`. Sin el campo, sí.
   */
  revertibleAqui?: boolean;
  /** Su diploma tiene versión de imprenta A3 (hoy, solo ISEIE). La da Certifex. */
  imprenta?: boolean;
}

/** Un correo del diploma, según Brevo (la misma cuenta que usa Certifex). */
export interface EnvioBrevo {
  messageId: string;
  asunto: string | null;
  remitente: string | null;
  destinatario: string | null;
  enviadoEn: string | null;
  entregadoEn: string | null;
  abiertoEn: string | null;
  problemas: { evento: string; fecha: string; motivo: string | null }[];
}

export interface EnviosDeDiploma {
  nexpediente: string;
  centro: string;
  alumno: string | null;
  titulacion: string | null;
  email: string | null;
  envios: EnvioBrevo[];
  /** Por qué la lista está vacía (Brevo sin configurar, caído, sin correos…). */
  motivo: string | null;
}

/**
 * «Terminaron sin pedir»: Moodle da la formación por terminada y el alumno aún no ha
 * pedido su diploma. Solo consulta. `aviso`: cuándo lo dio Moodle por terminado y cuándo
 * llegó el aviso al CRM (null si no llegó).
 */
export interface Terminado extends Candidato {
  aviso?: { en: string | null; recibidoEn: string | null; nota: number | null } | null;
}

export interface Pagina<T> { filas: T[]; total: number; pagina: number; tam: number; truncado?: boolean }

export interface ResumenDiplomas {
  pendientes: number;
  rechazadas: number;
  vigentes: number;
  revocados: number;
  porAvisar: number;
  sinEmitir: number;
  /** Terminaron en Moodle y aún no han pedido el diploma. */
  terminados?: number;
  /** «Por enviar al alumno»: lo mismo que el filtro «Pendiente de aviso» de Emitidos. */
  porEnviar?: number;
}

export interface FiltrosDiplomas {
  centro?: string;
  curso?: number;
  q?: string;
  desde?: string;
  hasta?: string;
  pagina?: number;
  tam?: number;
  todo?: '1';
}

export interface ResultadoAprobarEmitir {
  matriculaId: number;
  ok: boolean;
  /** 'emitir_bloqueado': sin DNI, o revisada a mano y sin programa; ni se aprueba ni se emite. */
  fase?: 'aprobar' | 'emitir' | 'emitir_bloqueado';
  /** Por qué se bloqueó: 'FALTA_DNI' (sin DNI, que es obligatorio) o 'DNI_SIN_COMPROBAR'. */
  codigo?: 'FALTA_DNI' | 'DNI_SIN_COMPROBAR' | string;
  nexpediente?: string;
  yaExistia?: boolean;
  error?: string;
  /** Con programa del CRM: lo que se mandó. */
  programa?: { horas: number | null; modulos: number; formacion: string | null; editado?: boolean };
  /** Sin programa del CRM (se usó lo de Moodle): por qué. */
  sinPrograma?: string;
}
/**
 * #1611: con «Enviar» (no con «Reenviar»), Certifex no manda lo que el alumno ya recibió y lo
 * devuelve con `ok: false` y `omitido`: «ya_enviado» (lo mandó un CRM) o «entregado» (el panel de
 * Certifex). No es un error.
 */
export type OmitidoPorCertifex = 'ya_enviado' | 'entregado';
export interface RespuestaAvisos { correoActivo: boolean; resultados: { nexpediente: string | null; ok: boolean; resultado?: ResultadoAviso; error?: string; omitido?: OmitidoPorCertifex }[] }
/** #1201: por qué un diploma no entra en un envío en lote (lo decide el servidor). */
export type MotivoSinEnviar = 'ya_enviado' | 'entregado' | 'sin_correo' | 'fuera_del_crm' | 'revocado' | 'anulado' | 'en_curso' | 'no_encontrado';
/**
 * #1201: el lote de Emitidos. Lo que no toca vuelve en `omitidos`, con su motivo, y no llega a
 * Certifex. Si no salió ninguno, `correoActivo` es null (no se preguntó).
 */
export interface RespuestaAvisosLote extends Omit<RespuestaAvisos, 'correoActivo'> {
  correoActivo: boolean | null;
  omitidos: { nexpediente: string; motivo: MotivoSinEnviar; error: string }[];
}
export interface RespuestaAvisosRechazo { correoActivo: boolean; resultados: { matriculaId: number | null; ok: boolean; resultado?: string; error?: string }[] }

const qs = (f: object) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p.toString();
};

export const diplomasApi = {
  resumen: (centro?: string) => client.get(`/certifex/diplomas/resumen?${qs({ centro })}`) as R<ResumenDiplomas>,
  solicitudes: (f: FiltrosDiplomas & { estado?: 'pendiente' | 'aprobada' | 'rechazada' | 'todas' }) =>
    client.get(`/certifex/diplomas/solicitudes?${qs(f)}`) as R<Pagina<Solicitud>>,
  /** Solo consulta: terminaron en Moodle y aún no han pedido el diploma. */
  terminados: (f: Omit<FiltrosDiplomas, 'desde' | 'hasta'>) =>
    client.get(`/certifex/diplomas/terminados?${qs(f)}`) as R<Pagina<Terminado>>,
  porAvisar: (f: { centro?: string; q?: string }) =>
    client.get(`/certifex/diplomas/por-avisar?${qs(f)}`) as R<{ porAvisar: Solicitud[]; sinEmitir: Solicitud[]; truncado?: boolean }>,
  diplomas: (f: FiltrosDiplomas & { estado?: 'vigentes' | 'revocados' | 'anulados' | 'todos'; aviso?: FiltroAviso }) =>
    // `sinRevertir` (#351): con `anulados`, el Certifex conectado aún no revierte (no hay esa lista).
    client.get(`/certifex/diplomas?${qs(f)}`) as R<Pagina<Diploma> & { sinRevertir?: boolean }>,
  /** Los correos del diploma en Brevo: enviado, entregado, abierto, Message-ID (justificante). */
  envios: (nexpediente: string) =>
    client.get(`/certifex/diplomas/envios?${qs({ exp: nexpediente })}`) as R<EnviosDeDiploma>,
  aprobarEmitir: (matriculaIds: number[]) =>
    client.post('/certifex/diplomas/aprobar-emitir', { matriculaIds }) as R<{ resultados: ResultadoAprobarEmitir[] }>,
  /** Emitir lo ya aprobado (reintento), también con el programa del CRM. */
  emitir: (matriculaIds: number[]) =>
    client.post('/certifex/diplomas/emitir', { matriculaIds }) as R<{ resultados: ResultadoAprobarEmitir[] }>,
  rechazar: (matriculaIds: number[], motivo: string) =>
    client.post('/certifex/diplomas/rechazar', { matriculaIds, motivo }) as R<{ resultados: ResultadoDecision[] }>,
  /** #1611: `reenviar` solo con «Reenviar»; sin él, Certifex no manda lo que ya salió. */
  avisos: (nexpedientes: string[], { reenviar = false }: { reenviar?: boolean } = {}) =>
    client.post('/certifex/diplomas/avisos', { nexpedientes, reenviar }) as R<RespuestaAvisos>,
  /** #1201: «Enviar al alumno (n)» desde Emitidos, hasta 10 por llamada. */
  avisosLote: (nexpedientes: string[]) => client.post('/certifex/diplomas/avisos/lote', { nexpedientes }) as R<RespuestaAvisosLote>,
  avisosRechazo: (matriculaIds: number[]) =>
    client.post('/certifex/diplomas/avisos-rechazo', { matriculaIds }) as R<RespuestaAvisosRechazo>,
  /** ¿El Certifex conectado ya revierte (su 0045)? Si no, `motivo` dice por qué (#351). */
  revertirDisponible: () =>
    client.get('/certifex/diplomas/revertir') as R<{ disponible: boolean; motivo: string | null }>,
  /**
   * «Revertir» (#351): el número se anula (no vale ni se reutiliza) y la matrícula vuelve a
   * «Aprobados sin diploma» para editarla y volver a emitir, con otro número. `aviso`:
   * revertido en Certifex, pero el CRM no lo pudo apuntar.
   */
  revertir: (nexpediente: string, motivo: string) =>
    client.post('/certifex/diplomas/revertir', { nexpediente, motivo }) as R<{
      ok: true; nexpediente: string; anulada: { en: string; por: string; motivo: string };
      matriculaId: number | null; registrado: boolean; aviso?: string;
    }>,
  revocar: (nexpediente: string, motivo: string) =>
    client.post('/certifex/diplomas/revocar', { nexpediente, motivo }) as R<{ ok: true; nexpediente: string }>,
  corregirNombre: (nexpediente: string, valor: string, motivo: string) =>
    client.post('/certifex/diplomas/corregir', { nexpediente, campo: 'alumno_nombre', valor, motivo }) as R<{ ok: true; nexpediente: string }>,
  /** El título del diploma ya emitido (Diego, 10/12/2026): mismo número y QR, con motivo. */
  corregirTitulo: (nexpediente: string, valor: string, motivo: string) =>
    client.post('/certifex/diplomas/corregir', { nexpediente, campo: 'titulacion', valor, motivo }) as R<{ ok: true; nexpediente: string }>,
  /**
   * Revisar antes de aprobar (solo sin diploma): el nombre va a Certifex; el correo del
   * CRM, la formación y el programa se guardan en el CRM. Devuelve la fila actualizada.
   */
  editar: (cambios: CambiosSolicitud) => client.post('/certifex/diplomas/editar', cambios) as R<Solicitud>,
  /**
   * Subir o cambiar la firma del alumno (CRM #349): PNG, JPG o WEBP. El servidor le quita
   * el fondo y la recorta al trazo. Devuelve la fila actualizada.
   */
  subirFirma: (matriculaId: number, archivo: File) => {
    const fd = new FormData();
    // El id antes que el archivo: multer lee los campos en orden.
    fd.append('matriculaId', String(matriculaId));
    fd.append('file', archivo);
    return client.post('/certifex/diplomas/firma', fd) as R<Solicitud>;
  },
  /** La firma que se imprimirá (PNG transparente), para verla. */
  firma: async (matriculaId: number): Promise<Blob> => {
    const t = getAccessToken();
    const r = await fetch(`${API_BASE_URL}/certifex/diplomas/firma/${matriculaId}`, {
      credentials: 'include',
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d?.error || `Error ${r.status}`);
    }
    return r.blob();
  },
  /**
   * «Nuevo diploma» (19/10): la solicitud desde cero, eligiendo el cliente y la formación.
   * Queda en «Por decidir» para aprobarla y emitirla como las que llegan de Moodle. El DNI es
   * obligatorio (20/10); si Certifex no lo acepta, se crea igual y `avisoDni` dice por qué.
   */
  nuevo: (d: { centro: string; leadId: number; productoId: number; nombre?: string; dni: string; tipoDocumento?: string | null }) =>
    client.post('/certifex/diplomas/nuevo', d) as R<{
      matriculaId: number; yaExistia: boolean; centro: string; curso: string; nombre: string; vinculadaMoodle?: boolean;
      dni?: string | null; avisoDni?: string | null;
    }>,
  /**
   * «Pasar a pendientes» (22/10/2026): pide el diploma en Certifex sobre la matrícula de
   * Moodle de quien terminó sin pedirlo (o que Moodle no da por terminada). El servidor pone
   * el nombre, el correo y el curso con lo que dice Certifex; `cursoRef` solo ayuda a
   * encontrarla. Queda en «Por decidir».
   */
  /** `forzar`: solo tras confirmar en la página que se pide sin terminar (#629). */
  pedir: (d: { matriculaId: number; centro: string; cursoRef?: number; forzar?: boolean }) =>
    client.post('/certifex/diplomas/pedir', d) as R<{ matriculaId: number; centro: string; curso: string; nombre: string; yaPedido: boolean }>,
  /** Las formaciones del catálogo del proyecto de ese campus, para elegir la vendida. */
  formaciones: (centro: string) => client.get(`/certifex/diplomas/formaciones?${qs({ centro })}`) as R<CatalogoDelCampus>,
  /** Los módulos de esa formación, leídos de la página del curso y guardados en el catálogo (12/10). */
  sincronizarTemario: (centro: string, productoId: number) =>
    client.post('/certifex/diplomas/formaciones/sincronizar', { centro, productoId }) as R<TemarioSincronizado>,
};
