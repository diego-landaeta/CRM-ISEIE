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
  /** «Tutor redactor» (CRM-ISEIE#962): de serie vale para redactar, no como tutora. */
  redacta?: boolean;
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
  /** Solo «Tutor redactor», sin un rol que cuente como tutora: redacta, no corrige ni atiende consultas. */
  solo_redacta?: boolean | null;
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

export const cursosMoodleApi = {
  campus: (tutorId: number) =>
    client.get(`/tutores/${tutorId}/cursos-moodle`) as Promise<ApiResponse<{ campus: CampusConCursos[] }>>,
  cursos: (tutorId: number, projectId: number, { pagina = 1, actualizar = false }: { pagina?: number; actualizar?: boolean } = {}) =>
    client.get(`/tutores/${tutorId}/campus/${projectId}/cursos-moodle?pagina=${pagina}${actualizar ? '&actualizar=1' : ''}`) as Promise<ApiResponse<CursosMoodleDelCampus>>,
};
