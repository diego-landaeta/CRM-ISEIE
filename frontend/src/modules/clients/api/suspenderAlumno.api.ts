import client from '@/shared/api/client';

/** Suspender y reactivar a mano la cuenta de un alumno en Moodle (no por impago). */
export interface CampusDelAlumno {
  projectId: number;
  campus: string;
  encendido: boolean;
  suspension: { motivo: string; desde: string; por: string | null } | null;
}
export interface AjusteSuspension { project_id: number; campus: string; activo: boolean }

const datos = <T,>(p: Promise<unknown>) => p.then((r) => (r as { data: T }).data);

export const suspenderAlumnoApi = {
  ver: (leadId: number | string) => datos<CampusDelAlumno[]>(client.get(`/moodle/suspension/alumnos/${leadId}`)),
  suspender: (leadId: number | string, projectId: number, motivo: string) =>
    datos<{ estado: string }>(client.post(`/moodle/suspension/alumnos/${leadId}`, { project_id: projectId, motivo })),
  reactivar: (leadId: number | string, projectId: number) =>
    datos<{ estado: string }>(client.post(`/moodle/suspension/alumnos/${leadId}/reactivar`, { project_id: projectId })),
  ajustes: () => datos<AjusteSuspension[]>(client.get('/moodle/suspension/ajustes')),
  guardarAjuste: (projectId: number, activo: boolean) =>
    datos<AjusteSuspension[]>(client.put(`/moodle/suspension/ajustes/${projectId}`, { activo })),
};
