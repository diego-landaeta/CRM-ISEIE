import client, { API_BASE_URL } from '@/shared/api/client';
import type { ApiResponse } from '@/shared/api/client';

// Control de horas propio (#1329). Aquí no hay nada para añadir ni cambiar horas:
// solo cuenta lo que mide el contador. Con HORAS_ACTIVO apagado, todo es 404.

export interface Parte { dia: string; segundos: number }
export interface Tramo {
  id: string; inicio: string; fin: string; abierto: boolean; nota: string;
  proyecto: string | null; tarea: string | null; partes: Parte[];
}
export interface MisTramos { user_id: number; tramos: Tramo[]; dias: Parte[] }
export interface Tarea { id: number; nombre: string; project_id: number | null; proyecto?: string | null }
export interface Proyecto { id: number; nombre: string }
export interface Captura {
  id: string; momento: string; actividad: number; programa: string; con_imagen: boolean;
}
export interface PersonaEquipo {
  user_id: number; nombre: string; segundos: number;
  tareas: { tarea_id: number | null; tarea: string | null; proyecto: string | null; segundos: number }[];
}
export interface Trabajando { user_id: number; nombre: string; inicio: string; tarea: string | null; proyecto: string | null }
export type ModoCapturas = 'completas' | 'borrosas' | 'sin';
export interface AjustesContador { capturas: ModoCapturas | null; cada_min: number | null; pausa_min: number | null }
export interface AjustesGenerales extends AjustesContador { dias_tras_pago: number | null }
export interface AjustesPersona extends AjustesContador { conservar: boolean }
export interface PersonaAjustes extends AjustesPersona { user_id: number; nombre: string }

export interface Ensayo {
  activo: boolean; capturas: number; meses: { user_id: number; persona: string; mes: string; capturas: number }[];
}

export type Sistema = 'windows' | 'linux';
export interface Instalador { sistema: Sistema; mb: number; firma: string }

type R<T> = Promise<ApiResponse<T>>;

export const horasApi = {
  instaladores: () => client.get('/horas/instaladores') as R<Instalador[]>,
  /** La abre el navegador: la descarga es suya, con su barra de progreso. */
  urlInstalador: (i: Instalador) => `${API_BASE_URL}/horas/instalador/${i.sistema}?${i.firma}`,
  tramos: (desde: string, hasta: string) => client.get(`/horas/tramos?${new URLSearchParams({ desde, hasta })}`) as R<MisTramos>,
  tareas: () => client.get('/horas/tareas') as R<Tarea[]>,
  proyectos: () => client.get('/horas/tareas/proyectos') as R<Proyecto[]>,
  crearTarea: (body: { nombre: string; project_id: number | null }) => client.post('/horas/tareas', body) as R<Tarea>,
  renombrarTarea: (id: number, nombre: string) => client.patch(`/horas/tareas/${id}`, { nombre }) as R<Tarea>,
  quitarTarea: (id: number) => client.delete(`/horas/tareas/${id}`) as R<{ archivada: boolean }>,
  capturas: (dia: string, userId?: number) =>
    client.get(`/horas/capturas?${new URLSearchParams({ dia, ...(userId ? { user_id: String(userId) } : {}) })}`) as R<Captura[]>,
  // Con sesión: se pide el archivo y se pinta desde memoria, nunca hay enlace público.
  imagen: (id: string) => client.get(`/horas/capturas/${id}/imagen`, { responseType: 'blob' }) as unknown as Promise<Blob>,
  equipo: (desde: string, hasta: string) => client.get(`/horas/equipo?${new URLSearchParams({ desde, hasta })}`) as R<PersonaEquipo[]>,
  // Con sesión, como las capturas: se baja a memoria y se guarda desde ahí.
  equipoExcel: (desde: string, hasta: string) =>
    client.get(`/horas/equipo/excel?${new URLSearchParams({ desde, hasta })}`, { responseType: 'blob' }) as unknown as Promise<Blob>,
  ahora: () => client.get('/horas/ahora') as R<Trabajando[]>,
  ajustes: () => client.get('/horas/ajustes') as R<{ general: AjustesGenerales | null; puede_generales: boolean }>,
  guardarAjustes: (body: Partial<AjustesGenerales>) => client.put('/horas/ajustes', body) as R<AjustesGenerales>,
  ensayoDeBorrado: () => client.get('/horas/borrado/ensayo') as R<Ensayo>,
  personas: () => client.get('/horas/ajustes/personas') as R<PersonaAjustes[]>,
  guardarPersona: (userId: number, body: AjustesPersona) => client.put(`/horas/ajustes/personas/${userId}`, body) as R<AjustesPersona>,
};

export function errorDe(e: unknown): string {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || 'Error desconocido';
}
