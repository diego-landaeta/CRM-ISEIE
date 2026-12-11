import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CurrencyDollar, Megaphone, ChartBar, GraduationCap, Cube, Plug, type Icon,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { Badge, type BadgeVariant } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { TODOS_LOS_PROYECTOS, ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import { CONEXIONES, estadoEnCampus, normalizar } from '@/modules/accounting/components/PanelDeConexiones';
import { CabeceraAjuste, FilaAjuste } from './FilaAjuste';

/**
 * AJUSTES › CONEXIONES (CRM-ISEIE#1030, gemela de CRM#1441): una fila por servicio con su estado y un botón
 * que lleva a donde se configura de verdad. Solo enseña lo que el servidor ya
 * dice; lo que no dice, no se adivina: sin dato, la fila sale sin estado y con
 * «Configurar».
 *
 *  · Stripe, PayPal, Google y Moodle: `GET /integrations/conexiones` (el panel de
 *    Integraciones), de los campus que se están mirando.
 *  · Meta Ads: `GET /meta-ads/accounts` del campus elegido (con «Todos» o una
 *    empresa no hay uno: sin estado).
 *  · WooCommerce: `GET /woocommerce/estado`, de los campus que se están mirando.
 *  · Make, webhooks y MCP: los escenarios de Make encendidos del campus elegido
 *    (`GET /make-webhooks`). Los webhooks y el MCP no tienen un «conectado».
 *
 * Cada fila sale con el permiso de la pantalla a la que lleva.
 */

export type EstadoConexion = 'ok' | 'error' | 'sin_probar' | 'sin' | 'apagado';

export interface Pastilla { variante: BadgeVariant; texto: string; sinConectar?: boolean }

/**
 * El estado de un servicio en uno o varios sitios (campus, cuentas…), en una
 * píldora corta. `contar`: con varios, «9 de 9 conectados» en vez de «Conectado».
 */
export function pastillaDe(estados: EstadoConexion[], contar = false): Pastilla | null {
  const n = estados.length;
  if (!n) return null;
  if (estados.every((e) => e === 'apagado')) return { variante: 'secondary', texto: 'Apagado' };
  const error = estados.filter((e) => e === 'error').length;
  const ok = estados.filter((e) => e === 'ok').length;
  const guardados = ok + estados.filter((e) => e === 'sin_probar').length;
  if (error) return { variante: 'destructive', texto: n === 1 ? 'Con error' : `Con error en ${error} de ${n}` };
  if (ok === n) return { variante: 'exito', texto: contar && n > 1 ? `${n} de ${n} conectados` : 'Conectado' };
  if (guardados === n) return { variante: 'default', texto: 'Sin probar' };
  if (guardados === 0) return { variante: 'secondary', texto: 'Sin conectar', sinConectar: true };
  return { variante: 'aviso', texto: `${guardados} de ${n} conectados` };
}

interface Fila {
  id: string;
  nombre: string;
  frase: string;
  icono: Icon;
  /** Ver la fila: alguno de estos permisos (los de la pantalla a la que lleva). */
  permisos: string[];
  /** Adónde lleva «Configurar»; según los permisos, si hay más de una pantalla. */
  destino: (can: (k: string) => boolean) => string;
}

const INTEGRACIONES = (seccion: string) => `/accounting/integrations?seccion=${seccion}`;

export const FILAS: Fila[] = [
  { id: 'stripe', nombre: 'Stripe', frase: 'Pagos, links de pago y disputas', icono: CurrencyDollar, permisos: ['integrations.view'], destino: () => INTEGRACIONES('stripe') },
  { id: 'paypal', nombre: 'PayPal y banco', frase: 'Conciliación de movimientos', icono: CurrencyDollar, permisos: ['integrations.view'], destino: () => INTEGRACIONES('paypal') },
  { id: 'meta', nombre: 'Meta Ads', frase: 'Anuncios y formularios de captación', icono: Megaphone, permisos: ['meta_ads.view'], destino: () => '/meta-ads' },
  { id: 'google', nombre: 'Google Ads y Analytics', frase: 'Anuncios, conversiones y tráfico', icono: ChartBar, permisos: ['integrations.view'], destino: () => INTEGRACIONES('ga4') },
  { id: 'moodle', nombre: 'Campus Moodle', frase: 'Matrículas, cursos y consultas', icono: GraduationCap, permisos: ['integrations.view'], destino: () => INTEGRACIONES('moodle') },
  { id: 'woocommerce', nombre: 'WooCommerce', frase: 'Productos de la tienda', icono: Cube, permisos: ['woocommerce.view'], destino: () => '/woocommerce' },
  {
    id: 'automatizaciones', nombre: 'Make, webhooks y MCP', frase: 'Automatizaciones y acceso de asistentes', icono: Plug,
    permisos: ['webhooks.view', 'make.view', 'webhooks_salientes.view', 'mcp.usar'],
    destino: (can) => (['webhooks.view', 'make.view', 'webhooks_salientes.view'].some(can) ? '/conexion/webhooks' : '/conexion/mcp'),
  },
];

/** ¿Ve alguna fila? Si no, la entrada «Conexiones» ni sale. */
export function filasVisibles(can: (k: string) => boolean): Fila[] {
  return FILAS.filter((f) => f.permisos.some(can));
}

/** `antes`: delante de la frase («9 campus · matrículas…»); `despues`: detrás («… · 3 cuentas»). */
interface Estado { pastilla: Pastilla | null; antes?: string; despues?: string }

export function detalleDe(frase: string, e?: Estado): string {
  if (e?.antes) return `${e.antes} · ${frase.charAt(0).toLowerCase()}${frase.slice(1)}`;
  if (e?.despues) return `${frase} · ${e.despues}`;
  return frase;
}

type Datos = ReturnType<typeof normalizar>;

/** Lo de `/integrations/conexiones`, fila a fila. */
export function desdeIntegraciones(datos: Datos): Record<string, Estado> {
  const def = (clave: string) => CONEXIONES.find((d) => d.clave === clave);
  const enCampus = (clave: string) => {
    const d = def(clave);
    if (!d || d.oculta?.(datos.disponibles)) return [];
    return datos.campus
      .map((c) => estadoEnCampus(d, c, datos.disponibles))
      .filter((e): e is EstadoConexion => e !== null);
  };
  const cuentasStripe = datos.campus.filter((c) => c.integraciones.some((i) => i.provider === 'stripe' && i.has_secret)).length;
  const moodle = enCampus('moodle');
  return {
    stripe: {
      pastilla: pastillaDe(enCampus('stripe')),
      despues: cuentasStripe > 1 ? `${cuentasStripe} cuentas` : undefined,
    },
    paypal: { pastilla: pastillaDe(enCampus('paypal')) },
    google: { pastilla: pastillaDe([...enCampus('ga4'), ...enCampus('gsc'), ...enCampus('google_ads')]) },
    moodle: { pastilla: pastillaDe(moodle, true), antes: moodle.length > 1 ? `${moodle.length} campus` : undefined },
  };
}

export default function ConexionesTab() {
  const { can } = usePermission();
  const { activeProject, activeIssuerId, isAllProjects } = useProjectContext() as {
    activeProject?: { id?: number | null } | null;
    activeIssuerId?: number | null;
    isAllProjects?: boolean;
  };
  const filas = filasVisibles(can);
  const ambito = ambitoComoObjeto({ activeIssuerId, activeProject });
  // Un campus concreto: lo que solo se pide de uno (Meta Ads, Make).
  const unCampus = !isAllProjects && !activeIssuerId && activeProject?.id && activeProject.id !== TODOS_LOS_PROYECTOS
    ? Number(activeProject.id) : null;
  const clave = JSON.stringify(ambito);
  const [estados, setEstados] = useState<Record<string, Estado>>({});

  const verIntegraciones = can('integrations.view');
  const verMeta = can('meta_ads.view');
  const verWoo = can('woocommerce.view');
  const verMake = can('make.view');

  useEffect(() => {
    let vivo = true;
    setEstados({});
    const poner = (parte: Record<string, Estado>) => { if (vivo) setEstados((antes) => ({ ...antes, ...parte })); };
    const datosDe = <T,>(r: { data?: unknown }) => ((r?.data as { data?: T })?.data ?? r?.data) as T;

    if (verIntegraciones) {
      client.get('/integrations/conexiones', { params: ambito })
        .then((r) => poner(desdeIntegraciones(normalizar(datosDe(r)))))
        .catch(() => {});
    }
    if (verMeta && unCampus) {
      client.get('/meta-ads/accounts', { params: { projectId: unCampus } })
        .then((r) => {
          const cuentas = datosDe<Array<{ last_sync_status?: string | null }>>(r);
          if (!Array.isArray(cuentas)) return;
          const lista: EstadoConexion[] = cuentas.length
            ? cuentas.map((c) => (c.last_sync_status === 'error' ? 'error' : c.last_sync_status === 'ok' ? 'ok' : 'sin_probar'))
            : ['sin'];
          poner({ meta: { pastilla: pastillaDe(lista), despues: cuentas.length > 1 ? `${cuentas.length} cuentas` : undefined } });
        })
        .catch(() => {});
    }
    if (verWoo) {
      client.get('/woocommerce/estado', { params: ambito })
        .then((r) => {
          const tiendas = datosDe<Array<{ conectado?: boolean; activo?: boolean }>>(r);
          if (!Array.isArray(tiendas)) return;
          const lista: EstadoConexion[] = tiendas.map((t) => (!t.conectado ? 'sin' : t.activo ? 'ok' : 'apagado'));
          poner({ woocommerce: { pastilla: pastillaDe(lista) } });
        })
        .catch(() => {});
    }
    if (verMake && unCampus) {
      client.get('/make-webhooks', { params: { projectId: unCampus } })
        .then((r) => {
          const escenarios = datosDe<Array<{ active?: boolean }>>(r);
          if (!Array.isArray(escenarios)) return;
          const activos = escenarios.filter((e) => e.active).length;
          // Sin ninguno encendido no se sabe si hay webhooks o MCP: sin estado.
          if (activos) poner({ automatizaciones: { pastilla: { variante: 'exito', texto: `${activos} ${activos === 1 ? 'activa' : 'activas'}` } } });
        })
        .catch(() => {});
    }
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, unCampus, verIntegraciones, verMeta, verWoo, verMake]);

  return (
    <div>
      <CabeceraAjuste titulo="Conexiones" descripcion="Servicios externos que usa el CRM. Las claves se guardan cifradas." />
      <div className="space-y-3.5" data-testid="ajustes-conexiones">
        {filas.map((f) => {
          const e = estados[f.id];
          const p = e?.pastilla ?? null;
          return (
            <FilaAjuste
              key={f.id}
              icono={f.icono}
              titulo={f.nombre}
              detalle={detalleDe(f.frase, e)}
            >
              {p && <Badge variant={p.variante}>{p.texto}</Badge>}
              <Button asChild variant="outline" size="sm">
                <Link to={f.destino(can)} aria-label={`${p?.sinConectar ? 'Conectar' : 'Configurar'} ${f.nombre}`}>
                  {p?.sinConectar ? 'Conectar' : 'Configurar'}
                </Link>
              </Button>
            </FilaAjuste>
          );
        })}
      </div>
    </div>
  );
}
