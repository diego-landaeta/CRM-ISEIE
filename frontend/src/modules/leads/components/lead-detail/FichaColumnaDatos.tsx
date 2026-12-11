import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Lead } from '@/shared/types';
import { useAuth } from '@/contexts/AuthContext';
import SeccionPlegable, { ListaDatos } from '@/shared/components/ui/SeccionPlegable';
import AccionNoPermitida from '@/shared/components/ui/AccionNoPermitida';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';
import { EtiquetaDiploma, leerDiplomaDeLaFicha } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';
import { DIPLOMA_EN_LA_FICHA, cuotaCobrada, cuotaVencida, type ResumenDeLaFicha } from '../../hooks/useResumenDeLaFicha';
import { diaYMes, euros, haceCuanto } from './fechasDeLaFicha';

// La etiqueta redonda de la propuesta: 12 px, 1 px arriba y abajo, 8 a los lados.
const PILDORA = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-px text-xs font-medium';
const ENLACE = 'text-[13px] text-primary hover:underline';

/**
 * La columna de la izquierda de la ficha: los datos de la persona en secciones que se
 * pliegan. Arriba lo de cada día (contacto, venta, cuotas, proceso); plegado, lo que se
 * mira de vez en cuando. Lo que no tiene datos, no sale.
 */
export default function FichaColumnaDatos({
  lead, resumen, contacto, proceso, extras, onVerPagos, onVerCampus, onFusionar,
}: {
  lead: Lead;
  resumen: ResumenDeLaFicha;
  /** La sección «Contacto» (se edita ahí mismo). */
  contacto: ReactNode;
  /** El proceso comercial, que sale solo si tiene pasos. */
  proceso: ReactNode;
  /** El resto de secciones, ya plegadas: interés, origen, recordatorios, correos. */
  extras: ReactNode;
  onVerPagos: () => void;
  onVerCampus: () => void;
  onFusionar: () => void;
}) {
  const venta = resumen.ventas[0];
  const cuotas = resumen.cuotas;
  const pendientes = cuotas.filter((c) => !cuotaCobrada(c));
  // Primero las vencidas, después la siguiente que toca; dos como mucho.
  const aVer = [...pendientes.filter((c) => cuotaVencida(c)), ...pendientes.filter((c) => !cuotaVencida(c))].slice(0, 2);
  const factura = cuotas.find((c) => c.factura_codigo);
  const cursos = (resumen.campus?.campus || []).flatMap((c) => (c.cursos || []).map((k) => ({ ...k, campus: c.campus })));

  return (
    <div>
      {contacto}

      {venta ? (
        <SeccionPlegable titulo="Venta">
          <ListaDatos filas={[
            ['Programa', venta.producto_contratado || 'Sin producto'],
            ['Importe', <span key="importe" className="tabular-nums">{euros(venta.importe_total)}{cuotas.length > 1 ? ` en ${cuotas.length} cuotas` : ''}</span>],
            // Con cuotas, lo cobrado ya se lee en «Cuotas»; sin ellas, aquí.
            cuotas.length === 0 && ['Cobrado', <span key="cobrado" className="tabular-nums">{euros(venta.importe_pagado)}</span>],
            factura && ['Factura', `${factura.factura_codigo}${factura.factura_estado ? ` · ${factura.factura_estado}` : ''}`],
            resumen.ventas.length > 1 && ['Otras', <button key="otras" type="button" onClick={onVerPagos} className={ENLACE}>{resumen.ventas.length - 1} venta{resumen.ventas.length > 2 ? 's' : ''} más</button>],
          ]} />
        </SeccionPlegable>
      ) : (lead.producto_nombre || lead.producto_interes) ? (
        <SeccionPlegable titulo="Interés">
          <ListaDatos filas={[['Programa', lead.producto_nombre || lead.producto_interes]]} />
        </SeccionPlegable>
      ) : null}

      {cuotas.length > 0 && (
        <SeccionPlegable titulo="Cuotas">
          <div className="grid gap-1.5 text-[13px]">
            {aVer.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2">
                <span className="tabular-nums">{c.numero} de {cuotas.length} · {diaYMes(c.fecha_vencimiento)}</span>
                {cuotaVencida(c)
                  ? <span className={`${PILDORA} bg-destructive-soft text-destructive-soft-foreground`}>Vencida · {euros(c.importe_previsto)}</span>
                  : <span className={`${PILDORA} bg-muted text-muted-foreground`}>Próxima</span>}
              </div>
            ))}
            <div className="flex items-center justify-between gap-2">
              <span className="text-tenue">{cuotas.length - pendientes.length} pagada{cuotas.length - pendientes.length === 1 ? '' : 's'}</span>
              <button type="button" onClick={onVerPagos} className={ENLACE}>Ver todas</button>
            </div>
          </div>
        </SeccionPlegable>
      )}

      {proceso}

      {venta && (
        <SeccionPlegable titulo="Campus" abierta={false}>
          {cursos.length ? (
            <div className="grid gap-2 text-[13px]">
              {cursos.map((k) => (
                <div key={`${k.campus}-${k.id}`} className="flex items-start justify-between gap-2">
                  <span className="min-w-0">{k.nombre || 'Curso sin nombre'}<span className="block text-xs text-tenue">{k.campus}</span></span>
                  <span className="whitespace-nowrap text-xs text-tenue tabular-nums">
                    {k.progreso != null ? `${Math.round(k.progreso)} % · ` : ''}{k.ultimoAcceso ? haceCuanto(k.ultimoAcceso) : 'sin entrar'}
                  </span>
                </div>
              ))}
              <button type="button" onClick={onVerCampus} className={`${ENLACE} justify-self-end`}>Ver el detalle</button>
            </div>
          ) : (
            <p className="text-[13px] text-tenue">{resumen.cargando ? 'Leyendo el campus…' : 'No sale en ningún campus todavía.'}</p>
          )}
        </SeccionPlegable>
      )}

      {/* En ISEIE la ficha no trae el diploma (ver useResumenDeLaFicha). */}
      {DIPLOMA_EN_LA_FICHA && (venta || resumen.diplomas.length > 0) && (
        <SeccionPlegable titulo="Diploma" abierta={false}>
          <DiplomasDeLaFicha resumen={resumen} />
        </SeccionPlegable>
      )}

      <SeccionDuplicados lead={lead} onFusionar={onFusionar} />

      {extras}
    </div>
  );
}

/** Los diplomas de la persona, o cuándo se piden. En la columna del PC y en «Campus» del móvil. */
export function DiplomasDeLaFicha({ resumen }: { resumen: ResumenDeLaFicha }) {
  if (!resumen.diplomas.length) return <p className="text-[13px] text-tenue">Se pide cuando termine el curso.</p>;
  return (
    <ul className="grid gap-2 text-[13px]">
      {resumen.diplomas.map((d) => {
        const l = leerDiplomaDeLaFicha(d);
        return (
          <li key={d.matricula_id} className="flex items-start justify-between gap-2">
            <span className="min-w-0">{d.curso_nombre || 'Curso sin nombre'}<span className="block text-xs text-tenue">{l.detalle}</span></span>
            <EtiquetaDiploma lectura={l} className="shrink-0" />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * «Duplicados y fusión». Abierta si este prospecto es un duplicado: es lo primero que
 * hay que resolver. En la columna del PC; en el móvil, en «Datos de contacto» (el «⋮»)
 * y, si es un duplicado, también arriba de «Resumen».
 */
export function SeccionDuplicados({ lead, onFusionar }: { lead: Lead; onFusionar: () => void }) {
  const porQueNoFusionar = usePorQueNo()('leads.edit', 'fusionar duplicados');
  // En ISEIE fusiona un admin (como en la barra de la ficha de antes): a quien no lo
  // es y tiene el permiso no le sale nada nuevo (#423); sin el permiso, apagado y dice cuál.
  const { user } = useAuth();
  const esAdmin = user?.role === 'superadmin' || user?.role === 'admin';
  return (
    <SeccionPlegable titulo="Duplicados y fusión" abierta={Boolean(lead.lead_duplicado_de)}>
      <div className="grid gap-2 text-[13px]">
        {lead.lead_duplicado_de ? (
          <p role="alert" className="text-warning-soft-foreground">
            Este correo ya estaba en el CRM.{' '}
            <Link to={`/leads/${lead.lead_duplicado_de}`} className="font-medium underline">Ver el original #{lead.lead_duplicado_de}</Link>
          </p>
        ) : (
          <p className="text-tenue">Si esta persona está dos veces, júntalas: se unen sus interacciones, recordatorios y ventas.</p>
        )}
        <div>
          {!porQueNoFusionar && !esAdmin ? null : porQueNoFusionar ? (
            <AccionNoPermitida porque={porQueNoFusionar} testId="fusionar-no-permitido"
              className="inline-flex h-7 items-center rounded-[7px] border border-border px-2.5 text-[13px] font-medium opacity-50">
              Fusionar duplicado
            </AccionNoPermitida>
          ) : (
            <button type="button" onClick={onFusionar}
              title="Fusionar este prospecto con un duplicado (combina interacciones, recordatorios, ventas, etc)"
              className="inline-flex h-7 items-center rounded-[7px] border border-border bg-card px-2.5 text-[13px] font-medium hover:bg-muted">
              Fusionar duplicado
            </button>
          )}
        </div>
      </div>
    </SeccionPlegable>
  );
}

/**
 * Para meter una tarjeta de las de siempre (interés, origen, recordatorios, correos)
 * dentro de una sección plegable: le quita el marco y su título, que ya lo pone la sección.
 * El título sigue ahí para los lectores de pantalla.
 */
export function SinMarco({ children }: { children: ReactNode }) {
  return (
    <div className="[&>*]:rounded-none [&>*]:border-0 [&>*]:bg-transparent [&>*]:p-0 [&>*]:shadow-none [&_h3]:sr-only">
      {children}
    </div>
  );
}
