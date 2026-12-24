import client, { getAccessToken } from '@/shared/api/client';

/*
  Zadarma (CRM#137): llamar por la centralita, las extensiones de cada persona y
  el reporte de llamadas. Lo que se puede hacer lo decide el servidor con la
  sesión; aquí solo se pide.
*/

/** Un campus con Zadarma conectado que alcanza quien pregunta, y SU extensión allí. */
export interface CampusZadarma {
  project_id: number;
  extension: string | null;
  /** La cuenta es de la empresa: el teléfono deja elegir desde cuál se llama. */
  issuer_id?: number | null;
  empresa?: string | null;
}

/** La clave temporal para hablar desde el navegador con esa extensión. */
export interface ClaveDelTelefono { extension: string; sip: string; clave: string }

export interface ResultadoLlamada {
  extension: string;
  numero: string;
  lead_id: number;
}

export interface ExtensionDePersona {
  user_id: number;
  nombre: string;
  role: string;
  extension: string | null;
  /** La tiene en unos campus de la empresa y en otros no: al guardar se completa. */
  incompleta?: boolean;
}

/** La cuenta de Zadarma de una empresa: vale para todos sus campus. */
export interface EmpresaZadarma {
  issuer_id: number;
  empresa: string;
  campus: { id: number; nombre: string; conectado: boolean }[];
  /** Campus que aún no la tienen (nuevos, o solo se puso en uno). */
  faltan: string[];
  has_secret: boolean;
  secret_preview: string | null;
  zadarma_secret_preview: string | null;
  zona_horaria: string;
  /** A quién se avisa cuando queda poco saldo; vacío, a nadie. */
  aviso_saldo_correo?: string;
  aviso_saldo_minimo?: number;
  last_test_status: 'success' | 'error' | null;
  last_test_message: string | null;
  last_test_at: string | null;
}

export interface FilaLlamadas {
  user_id: number | null;
  comercial: string;
  llamadas: number;
  salientes: number;
  entrantes: number;
  contestadas: number;
  no_contestadas: number;
  segundos: number;
  media_segundos: number;
  personas: number;
}

export interface ReporteLlamadas {
  desde: string;
  hasta: string;
  conectado: boolean;
  filas: FilaLlamadas[];
  equipo: Omit<FilaLlamadas, 'user_id' | 'comercial' | 'personas'>;
}

// Una sola petición por persona y carga de la app: el botón sale en muchas
// fichas y chats, y lo que dice cambia solo cuando un admin conecta un campus o
// pone extensiones.
//
// Guardada POR PERSONA: si en la misma pestaña se sale y entra otra (un
// ordenador compartido), no puede heredar las extensiones de la anterior. Se
// sabe quién es por el token de la sesión (su `userId`), sin depender de que
// alguien vacíe esto al salir.
let estado: { userId: string; promesa: Promise<CampusZadarma[]> } | null = null;

function quienSoy(): string {
  const token = getAccessToken();
  if (!token) return '';
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return String(carga.userId ?? carga.id ?? '');
  } catch {
    return '';
  }
}

export function getEstado({ refrescar = false } = {}): Promise<CampusZadarma[]> {
  const userId = quienSoy();
  if (estado && estado.userId === userId && !refrescar) return estado.promesa;
  const promesa = client.get<CampusZadarma[]>('/zadarma/estado')
    .then((r) => (r.success && Array.isArray(r.data) ? r.data : []))
    .catch((err: { status?: number }) => {
      // Sin permiso (403) o sin el módulo (404) la respuesta no va a cambiar:
      // no hay Zadarma y se recuerda. Cualquier otro fallo (red, 500) NO se
      // guarda: la próxima ficha lo vuelve a preguntar.
      if (err?.status !== 403 && err?.status !== 404 && estado?.promesa === promesa) estado = null;
      return [] as CampusZadarma[];
    });
  estado = { userId, promesa };
  return promesa;
}

export async function llamar(leadId: number): Promise<ResultadoLlamada> {
  const r = await client.post<ResultadoLlamada>('/zadarma/llamar', { lead_id: leadId });
  return r.data as ResultadoLlamada;
}

/** Hablar desde el navegador: la clave del teléfono y, justo antes de marcar, a qué número. */
export async function pedirTelefono(projectId: number): Promise<ClaveDelTelefono> {
  const r = await client.post<ClaveDelTelefono>('/zadarma/telefono', { project_id: projectId });
  return r.data as ClaveDelTelefono;
}
export async function marcar(a: { lead_id: number } | { project_id: number; numero: string }): Promise<ResultadoLlamada> {
  const r = await client.post<ResultadoLlamada>('/zadarma/marcar', a);
  return r.data as ResultadoLlamada;
}

/** Quién está llamando ahora por la misma extensión; null, línea libre. */
export interface LineaOcupada { nombre: string; segundos: number }
export async function getLinea(projectId: number): Promise<LineaOcupada | null> {
  const r = await client.get<LineaOcupada | null>(`/zadarma/linea/${projectId}`);
  return r.data ?? null;
}
/** «Sigo hablando» o «he colgado». Si falla no pasa nada: la línea se libera sola. */
export async function seguirLinea(projectId: number, sigue: boolean): Promise<void> {
  await client.post('/zadarma/linea', { project_id: projectId, sigue }).catch(() => undefined);
}

/** Una llamada terminada, como la contó Zadarma al colgar. */
export interface LlamadaDelHistorial {
  id: number; lead_id: number | null; lead_nombre: string | null; numero: string;
  direccion: 'saliente' | 'entrante'; inicio: string; duracion_seg: number;
  contestada: boolean; estado: string | null; persona: string | null;
}
export async function getHistorial(q: { projectId: number; issuerId: number | null; mias: boolean }): Promise<{ ve_mas: boolean; llamadas: LlamadaDelHistorial[] }> {
  const de = q.issuerId ? `issuerId=${q.issuerId}` : `projectId=${q.projectId}`;
  const r = await client.get<{ ve_mas: boolean; llamadas: LlamadaDelHistorial[] }>(`/zadarma/historial?${de}&mias=${q.mias ? 1 : 0}`);
  return r.data ?? { ve_mas: false, llamadas: [] };
}

const deEmpresa = (issuerId: number) => `/zadarma/empresas/${issuerId}`;

export async function getEmpresas(): Promise<EmpresaZadarma[]> {
  const r = await client.get<EmpresaZadarma[]>('/zadarma/empresas');
  return r.data ?? [];
}

export async function guardarCuenta(
  issuerId: number, cuenta: { api_key?: string; api_secret?: string; zona_horaria?: string; aviso_saldo_correo?: string; aviso_saldo_minimo?: number },
): Promise<EmpresaZadarma> {
  const r = await client.put<EmpresaZadarma>(deEmpresa(issuerId), cuenta);
  getEstado({ refrescar: true });
  return r.data as EmpresaZadarma;
}

export async function probarCuenta(issuerId: number): Promise<{ ok: boolean; message: string }> {
  const r = await client.post<{ ok: boolean; message: string }>(`${deEmpresa(issuerId)}/probar`);
  return r.data as { ok: boolean; message: string };
}

export async function quitarCuenta(issuerId: number): Promise<EmpresaZadarma> {
  const r = await client.delete<EmpresaZadarma>(deEmpresa(issuerId));
  getEstado({ refrescar: true });
  return r.data as EmpresaZadarma;
}

/** Una extensión que existe en la centralita de Zadarma. */
export interface ExtensionReal { extension: string; nombre: string | null; conectada: boolean | null }

export async function getCentralita(issuerId: number): Promise<ExtensionReal[]> {
  const r = await client.get<ExtensionReal[]>(`${deEmpresa(issuerId)}/centralita`);
  return r.data ?? [];
}

export async function getExtensiones(issuerId: number): Promise<ExtensionDePersona[]> {
  const r = await client.get<ExtensionDePersona[]>(`${deEmpresa(issuerId)}/extensiones`);
  return r.data ?? [];
}

export async function guardarExtensiones(
  issuerId: number,
  extensiones: { user_id: number; extension: string | null }[],
): Promise<ExtensionDePersona[]> {
  const r = await client.put<ExtensionDePersona[]>(`${deEmpresa(issuerId)}/extensiones`, { extensiones });
  getEstado({ refrescar: true });
  return r.data ?? [];
}

/** `ambito` es lo de `ambitoComoObjeto`: `{}`, `{ projectId }` o `{ issuerId }`. */
export async function getReporte(
  ambito: { projectId?: number; issuerId?: number },
  desde: string,
  hasta: string,
): Promise<ReporteLlamadas> {
  const p = new URLSearchParams({ desde, hasta });
  Object.entries(ambito).forEach(([k, v]) => p.set(k, String(v)));
  const r = await client.get<ReporteLlamadas>(`/zadarma/reporte?${p.toString()}`);
  return r.data as ReporteLlamadas;
}
