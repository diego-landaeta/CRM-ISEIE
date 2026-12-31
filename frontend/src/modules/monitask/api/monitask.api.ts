import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/api/client';

// Monitask en el CRM (#236): la conexión, la actividad de cada persona y el cotejo
// con las facturas de colaboradores. Todo contesta 404 si el servidor tiene
// MONITASK_ACTIVO apagado: la pantalla lo trata como «apagado».

/** Una cuenta de Monitask: una por sociedad (CRM-ISEIE#1064). */
export interface ConexionMonitask {
  id: number;
  nombre: string | null;
  issuer_id: number | null;
  issuer_nombre: string | null;
  client_id: string | null;
  tiene_secreto: boolean;
  secreto_cola: string | null;
  conectada: boolean;
  conectada_at: string | null;
  conectada_por: string | null;
  renueva_sola: boolean;
  access_caduca_at: string | null;
  margen_pct: number;
  redirect_uri: string | null;
  ultima_sync_at: string | null;
  ultima_sync: {
    desde?: string; hasta?: string; personas?: number; dias?: number; emparejadas?: number; avisos?: number;
    sin_actividad?: boolean; errores?: Array<{ que: string; error: string }>; fallo?: string;
    // Cuántas entradas y tramos de actividad mandó Monitask y cuántas entendió el CRM.
    leidas?: { entradas?: { llegan: number; se_entienden: number }; actividad?: { llegan: number; se_entienden: number } };
  } | null;
  /** El correo de Monitask con el que se entró en esta cuenta. */
  cuenta?: string | null;
  /** Otra sociedad conectada con la MISMA cuenta de Monitask: una de las dos sobra. */
  cuenta_repetida_con?: string | null;
  ultimo_error: string | null;
  ultimo_error_at: string | null;
}

/** Arriba, la conexión 1 (la de serie), como antes; en `conexiones`, todas. */
export interface EstadoMonitask extends ConexionMonitask {
  activo: boolean;
  conexiones: ConexionMonitask[];
  sincronizando: boolean;
}

export interface ProyectoHoras { nombre: string; horas: number }

export interface ActividadPersona {
  monitask_id: number;
  nombre: string;
  correo: string | null;
  colaborador_id: number | null;
  colaborador_nombre: string | null;
  user_id: number | null;
  usuario_nombre: string | null;
  conexion_id?: number | null;
  /** La sociedad de cuya cuenta de Monitask llegó. */
  empresa?: string | null;
  horas: number;
  horas_activas: number | null;
  actividad_pct: number | null;
  dias: number;
  proyectos: ProyectoHoras[];
}

export interface DiaPersona {
  dia: string;
  horas: number;
  horas_activas: number | null;
  actividad_pct: number | null;
  entradas: number;
  proyectos: ProyectoHoras[];
  tareas: Array<{ nombre: string; proyecto: string; horas: number }>;
}

/** Un día al abrirlo. `capturas`: la hora (ms) de cada una; null, sin permiso para verlas. */
export interface DetalleDia {
  tramos: Array<{ inicio: string; fin: string; segundos: number; proyecto: string | null; tarea: string | null; manual: boolean }>;
  capturas: number[] | null;
}

export interface FilaCotejo {
  colaborador_id: number;
  nombre: string;
  email: string;
  con_monitask: boolean;
  /** Tiene ese mes horas del contador propio. */
  con_contador?: boolean;
  horas_facturadas: number | null;
  horas_otras_empresas: number;
  /** Monitask y el contador propio, sin contar dos veces el mismo día. */
  horas_registradas: number;
  horas_monitask: number;
  horas_contador?: number;
  horas_activas: number | null;
  actividad_pct: number | null;
  dias: number;
  sin_cotejo: boolean;
  diferencia_horas: number | null;
  diferencia_pct: number | null;
  fuera_de_margen: boolean;
  sin_factura: boolean;
  facturas: Array<{
    id: number; empresa: string; horas: number | null; modalidad: string | null;
    numero_factura: string | null; numero_recepcion: string | null; pagada: boolean;
  }>;
}

export interface Cotejo {
  periodo: string;
  margen_pct: number;
  filas: FilaCotejo[];
  resumen: { colaboradores: number; con_cotejo: number; factura_de_mas: number[]; factura_de_menos: number[] };
}

export interface PersonaMonitask {
  monitask_id: number;
  nombre: string;
  correo: string | null;
  emparejado: 'correo' | 'manual' | 'ninguno' | null;
  colaborador_id: number | null;
  colaborador_nombre: string | null;
  user_id: number | null;
  usuario_nombre: string | null;
  emparejado_por_nombre: string | null;
  // De qué cuenta de Monitask llegó (una por sociedad, CRM-ISEIE#1064).
  conexion_id?: number | null;
  conexion_nombre?: string | null;
  ultimo_dia: string | null;
}

export interface Personas {
  personas: PersonaMonitask[];
  colaboradores: Array<{ id: number; nombre: string; email: string; activo: boolean; user_id: number | null }>;
  usuarios: Array<{ id: number; nombre: string; email: string; role: string }>;
}

export const monitaskApi = {
  estado: () => client.get('/monitask/estado') as Promise<ApiResponse<EstadoMonitask>>,
  guardar: (body: { client_id: string; client_secret?: string; margen_pct?: number; conexion_id?: number }) =>
    client.put('/monitask/conexion', body) as Promise<ApiResponse<EstadoMonitask>>,
  desconectar: (todo = false, conexionId = 1) => {
    const qs = new URLSearchParams({ conexion: String(conexionId) });
    if (todo) qs.set('todo', '1');
    return client.delete(`/monitask/conexion?${qs}`) as Promise<ApiResponse<EstadoMonitask>>;
  },
  autorizar: (conexionId = 1) =>
    client.post('/monitask/conexion/autorizar', { conexion_id: conexionId }) as Promise<ApiResponse<{ url: string }>>,
  sincronizar: (body?: { desde?: string; hasta?: string; conexion_id?: number }) =>
    client.post('/monitask/sincronizar', body || {}) as Promise<ApiResponse<{ en_marcha: boolean; desde: string; hasta: string }>>,
  // Una conexión por sociedad (CRM-ISEIE#1064).
  crearConexion: (body: { nombre: string; issuer_id?: number | null }) =>
    client.post('/monitask/conexiones', body) as Promise<ApiResponse<EstadoMonitask>>,
  renombrarConexion: (id: number, body: { nombre: string; issuer_id?: number | null }) =>
    client.patch(`/monitask/conexiones/${id}`, body) as Promise<ApiResponse<EstadoMonitask>>,
  sociedades: () =>
    client.get('/projects/sociedades') as Promise<ApiResponse<Array<{ id: number; razon_social: string }>>>,
  actividad: (qs: URLSearchParams) =>
    client.get(`/monitask/actividad?${qs}`) as Promise<ApiResponse<ActividadPersona[]>>,
  dias: (id: number, qs: URLSearchParams) =>
    client.get(`/monitask/actividad/${id}/dias?${qs}`) as Promise<ApiResponse<{ persona: { monitask_id: number; nombre: string }; dias: DiaPersona[] }>>,
  detalleDelDia: (id: number, dia: string) =>
    client.get(`/monitask/actividad/${id}/dias/${dia}`) as Promise<ApiResponse<DetalleDia>>,
  captura: (id: number, dia: string, ms: number) =>
    client.get(`/monitask/actividad/${id}/dias/${dia}/capturas/${ms}`, { responseType: 'blob' }) as unknown as Promise<Blob>,
  cotejo: (mes: string) => client.get(`/monitask/cotejo?mes=${mes}`) as Promise<ApiResponse<Cotejo>>,
  personas: () => client.get('/monitask/personas') as Promise<ApiResponse<Personas>>,
  emparejar: (id: number, body: { colaborador_id?: number | null; user_id?: number | null; ninguno?: boolean }) =>
    client.patch(`/monitask/personas/${id}`, body) as Promise<ApiResponse<Personas>>,
};

export function errorDe(e: unknown): string {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || 'Error desconocido';
}

/** 7,5 h → «7,5 h». */
export function horasEscritas(h: number | null | undefined): string {
  if (h === null || h === undefined) return '—';
  return `${h.toLocaleString('es-ES', { maximumFractionDigits: 2 })} h`;
}
