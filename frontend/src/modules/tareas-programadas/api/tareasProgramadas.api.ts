import client from '@/shared/api/client';

/** De dónde sale un valor: puesto en la pantalla, del `.env` del servidor o el de siempre. */
export type Origen = 'pantalla' | 'servidor' | 'defecto';

export interface TareaProgramada {
  nombre: string;
  titulo: string;
  frase: string | null;
  apagada: { valor: boolean; origen: Origen; variable: string | null };
  /** maxMinutos: 60 si sale a una hora fija (CRM#1288); si no, una semana. */
  cada: { minutos: number; origen: Origen; variable: string | null; maxMinutos?: number };
  horas: Array<{ variable: string; etiqueta: string; defecto: number; valor: number; origen: Origen }>;
  /** El latido de este proceso: bien, fallando, caida, esperando o apagada. */
  estado: string | null;
  corriendo: boolean;
  ultima: { cuando: string; ok: boolean; mensaje: string | null; duracionMs: number | null } | null;
  cambiadoPor: string | null;
  cambiadoAt: string | null;
  /** El módulo del que depende (#1276, segunda parte): apagado, la tarea no corre. */
  modulo?: { clave: string; encendido: boolean } | null;
}

/**
 * De dónde sale el encendido de un módulo: puesto en la pantalla, su variable
 * del `.env`, encendido por ser un servidor de pruebas (local o /staging) o el
 * de siempre.
 */
export type OrigenModulo = 'pantalla' | 'servidor' | 'pruebas' | 'serie';

export interface Modulo {
  clave: string;
  grupo: string;
  /** 'pruebas': aún sin aprobar para producción. 'interruptor': un *_ACTIVO. */
  tipo: 'pruebas' | 'interruptor';
  titulo: string;
  frase: string;
  encendido: boolean;
  origen: OrigenModulo;
  en_pantalla: boolean | null;
  variable: string;
  de_serie: boolean | null;
  requiere: { clave: string; titulo: string } | null;
  /** En producción, sin su `=1` en el servidor: desde aquí solo se apaga (CRM#1299). */
  solo_apagar?: boolean;
  /** Sus pantallas las decide el frontal al compilar, hasta la CRM#1278. */
  pantallas_al_compilar?: boolean;
  /** El permiso propio para cambiar este módulo (CRM#1252); null = el general. */
  permiso?: string | null;
  permiso_nombre?: string | null;
  cambiado_por: string | null;
  cambiado_at: string | null;
}

/** null en un campo = devolverlo al servidor (o al de siempre). */
export interface CambiosTarea {
  apagada?: boolean | null;
  cada_minutos?: number | null;
  horas?: Record<string, number | null>;
}

export const tareasProgramadasApi = {
  listar: () => client.get<{ tareas: TareaProgramada[]; modulos: Modulo[]; grupos: Record<string, string> }>('/tareas-programadas'),
  /** true / false, o null para que vuelva a mandar el servidor. */
  cambiarModulo: (clave: string, encendido: boolean | null) => client.patch<{ modulo: Modulo }>(`/tareas-programadas/modulos/${clave}`, { encendido }),
  cambiar: (nombre: string, cambios: CambiosTarea) => client.patch<{ tarea: TareaProgramada; cambiados: string[] }>(`/tareas-programadas/${nombre}`, cambios),
};
