import client, { API_BASE_URL, getAccessToken } from '@/shared/api/client';

// Subir contenido a los módulos de un curso de Moodle (tutoras redactoras, plugin local_crm 1.19.0).
// El archivo va al servidor del CRM y de ahí al campus; el token del Moodle nunca llega aquí.

export type TipoContenido = 'archivo' | 'video' | 'enlace' | 'pagina' | 'tarea' | 'h5p' | 'scorm';

export interface CampusParaSubir { id: number; nombre: string; conectado: boolean }
export interface CursoParaSubir { id: number; nombre: string | null; visible: boolean }

export interface ActividadDelModulo {
  cmid: number;
  tipo: string | null;
  nombre: string | null;
  url: string | null;
  visible: boolean;
}
export interface ModuloDelCurso {
  id: number;
  numero: number;
  nombre: string | null;
  visible: boolean;
  actividades: ActividadDelModulo[];
}
export interface Subido {
  id: number;
  seccion: number;
  tipo: TipoContenido;
  nombre: string;
  archivo_nombre: string | null;
  archivo_bytes: number | null;
  cmid: number | null;
  url: string | null;
  visible: boolean;
  created_at: string;
  subido_por: string | null;
}

export interface DatosDeSubida {
  tipo: TipoContenido;
  nombre: string;
  descripcion?: string;
  visible?: boolean;
  url?: string;
  texto?: string;
  fechaEntrega?: string;
  archivo?: File | null;
  cursoNombre?: string;
}

export interface Creado {
  cmid: number | null;
  nombre: string;
  visible: boolean;
  url: string | null;
  tipo: TipoContenido;
  seccion: number;
}

export const contenidoApi = {
  campus: () => client.get('/moodle/contenido/campus')
    .then((r) => r as { data: { campus: CampusParaSubir[]; tope_mb: number } }),
  cursos: (proyectoId: number) => client.get('/moodle/contenido/cursos', { params: { proyecto_id: proyectoId } })
    .then((r) => r as { data: { total: number; cursos: CursoParaSubir[] } }),
  curso: (proyectoId: number, cursoId: number) => client.get(`/moodle/contenido/cursos/${cursoId}`, { params: { proyecto_id: proyectoId } })
    .then((r) => r as { data: { secciones: ModuloDelCurso[]; subidos: Subido[] } }),
  /**
   * Sube con XMLHttpRequest y no con el cliente de siempre (fetch): fetch no dice cuánto lleva
   * subido, y un vídeo de cientos de MB sin barra de progreso parece colgado. Antes, una lectura
   * corta por el cliente, que renueva la sesión si caducó: así los megas no se mandan dos veces.
   */
  subir: async (proyectoId: number, cursoId: number, seccion: number, d: DatosDeSubida, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append('tipo', d.tipo);
    form.append('nombre', d.nombre);
    form.append('descripcion', d.descripcion ?? '');
    form.append('visible', d.visible ? '1' : '0');
    if (d.url) form.append('url', d.url);
    if (d.texto) form.append('texto', d.texto);
    if (d.fechaEntrega) form.append('fecha_entrega', d.fechaEntrega);
    if (d.cursoNombre) form.append('curso_nombre', d.cursoNombre);
    // El archivo, el último: así los campos llegan antes que los megas.
    if (d.archivo) form.append('archivo', d.archivo, d.archivo.name);
    await client.get('/moodle/contenido/campus');
    return new Promise<{ data: Creado }>((ok, ko) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}/moodle/contenido/cursos/${cursoId}/secciones/${seccion}?proyecto_id=${proyectoId}`);
      xhr.withCredentials = true;
      const token = getAccessToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable && e.total) onProgress(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => {
        let cuerpo: { data?: Creado; error?: string } | null = null;
        try { cuerpo = JSON.parse(xhr.responseText); } catch { cuerpo = null; }
        if (xhr.status >= 200 && xhr.status < 300 && cuerpo?.data) return ok(cuerpo as { data: Creado });
        if (xhr.status === 413 && !cuerpo?.error) return ko(new Error('El archivo es más grande de lo que admite el servidor.'));
        if (xhr.status === 401) return ko(new Error('Tu sesión ha caducado: vuelve a entrar y súbelo otra vez.'));
        return ko(new Error(cuerpo?.error || `No se ha podido subir (error ${xhr.status}).`));
      };
      xhr.onerror = () => ko(new Error('Se ha cortado la conexión mientras se subía. Vuelve a intentarlo.'));
      xhr.send(form);
    });
  },
};
