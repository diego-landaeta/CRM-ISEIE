import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/*
  Los cursos de Moodle del tutor, con su rol (CRM#1426 / CRM-ISEIE#1018). Solo lee.
  Permiso `tutores.cursos_moodle`; solo los campus de quien mira.
*/

/** Un rol del tutor en un curso, y si cuenta como tutora en ESE campus (CRM#1393). */
export interface RolEnElCurso {
  /** Nombre corto de Moodle: `editingteacher`, `teacher`, `manager`… */
  rol: string;
  /** Como se lee en Moodle en español: «Profesor», «Gestor»… */
  nombre: string;
  cuenta: boolean;
  /** Cuenta porque el campus lo añadió en Integraciones › Moodle. */
  anadido: boolean;
}

export interface CursoMoodleDelTutor {
  id: number;
  nombre: string | null;
  nombre_corto: string | null;
  /** false = oculto a los alumnos. */
  visible: boolean;
  /** La página de participantes del curso en Moodle. */
  enlace: string | null;
  /** false = no sale entre los matriculados activos (suspendida o vencida). null = no se ha podido leer. */
  activa: boolean | null;
  /** null = no se ha podido leer su rol (ver `error`). */
  roles: RolEnElCurso[] | null;
  cuenta_como_tutora: boolean | null;
  error: string | null;
}

export interface CursosMoodleDelCampus {
  project_id: number;
  campus: string;
  estado: 'activa' | 'pendiente' | 'baja' | null;
  total: number;
  pagina: number;
  paginas: number;
  por_pagina: number;
  cursos: CursoMoodleDelTutor[];
  leido_at: string | null;
  /** Sin cuenta vinculada o sin Moodle conectado: no se ha llamado. */
  aviso?: string;
  /** El campus no ha contestado. */
  error?: string;
}

export interface CampusConCursos {
  project_id: number;
  campus: string;
  estado: 'activa' | 'pendiente' | 'baja' | null;
  campus_conectado: boolean;
  con_cuenta: boolean;
}

/*
  Matricularle como profesor (CRM-ISEIE#1003) y, retirado, quitarle esas matrículas (#1017).
  ESCRIBE en Moodle. Permiso `tutores.matricular_moodle`; solo los campus de quien lo hace.
*/

/** Un rol que se le puede dar en ese campus. */
export interface RolQueSePuedeDar { rol: string; nombre: string }

export interface CursoDelCampus {
  id: number;
  nombre: string;
  visible: boolean;
  /** Ya está matriculado en él (con el rol que sea). */
  ya_esta: boolean;
  enlace: string | null;
}

export interface VistaPreviaMatricula {
  project_id: number;
  campus: string;
  activo: boolean;
  roles: RolQueSePuedeDar[];
  rol_de_serie: string;
  cursos: CursoDelCampus[];
  /** Al servicio del campus le falta la función: se dice antes de intentar. */
  falta: string | null;
  max_cursos: number;
  aviso?: string;
  error?: string;
}

export interface ResultadoDeCurso {
  id: number;
  nombre: string;
  enlace: string | null;
  resultado: 'matriculado' | 'ya_estaba' | 'quitado' | 'no_se_toca' | 'no_estaba' | 'error';
  motivo: string | null;
}

export interface MatriculaHecha {
  project_id: number;
  campus: string;
  rol: string;
  rol_nombre: string;
  resultados: ResultadoDeCurso[];
  matriculados: number;
  ya_estaban: number;
  fallidos: number;
}

export interface CursoParaQuitar {
  id: number;
  nombre: string;
  enlace: string | null;
  /** Por qué se le puede quitar: lo puso el CRM, es de sus formaciones, o las dos. */
  por: ('crm' | 'formacion')[];
  formaciones: string | null;
  roles: string[] | null;
  estado: 'se_quita' | 'no_se_toca' | 'sin_leer';
  motivo: string | null;
}

export interface VistaPreviaQuitar {
  project_id: number;
  campus: string;
  activo: boolean;
  cursos: CursoParaQuitar[];
  falta: string | null;
  aviso?: string;
  error?: string;
}

export interface QuitarHecho {
  project_id: number;
  campus: string;
  resultados: ResultadoDeCurso[];
  quitados: number;
  no_se_tocan: number;
  fallidos: number;
}

const base = (tutorId: number, projectId: number) => `/tutores/${tutorId}/campus/${projectId}`;

export const cursosMoodleApi = {
  campus: (tutorId: number) =>
    client.get(`/tutores/${tutorId}/cursos-moodle`) as Promise<ApiResponse<{ campus: CampusConCursos[]; activo?: boolean }>>,
  cursos: (tutorId: number, projectId: number, { pagina = 1, actualizar = false }: { pagina?: number; actualizar?: boolean } = {}) =>
    client.get(`/tutores/${tutorId}/campus/${projectId}/cursos-moodle?pagina=${pagina}${actualizar ? '&actualizar=1' : ''}`) as Promise<ApiResponse<CursosMoodleDelCampus>>,
  verMatricula: (tutorId: number, projectId: number) =>
    client.get(`${base(tutorId, projectId)}/matricular-moodle`) as Promise<ApiResponse<VistaPreviaMatricula>>,
  matricular: (tutorId: number, projectId: number, rol: string, cursos: number[]) =>
    client.post(`${base(tutorId, projectId)}/matricular-moodle`, { rol, cursos }) as Promise<ApiResponse<MatriculaHecha>>,
  verQuitar: (tutorId: number, projectId: number) =>
    client.get(`${base(tutorId, projectId)}/quitar-moodle`) as Promise<ApiResponse<VistaPreviaQuitar>>,
  quitar: (tutorId: number, projectId: number, cursos: number[]) =>
    client.post(`${base(tutorId, projectId)}/quitar-moodle`, { cursos }) as Promise<ApiResponse<QuitarHecho>>,
};
