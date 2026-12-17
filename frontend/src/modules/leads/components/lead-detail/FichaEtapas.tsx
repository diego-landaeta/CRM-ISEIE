import { Check } from '@phosphor-icons/react';
import type { Lead } from '@/shared/types';
import { cn } from '@/shared/lib/utils';
import { leerDiplomaDeLaFicha } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';
import { DIPLOMA_EN_LA_FICHA, cuotaCobrada, cuotaVencida, type ResumenDeLaFicha } from '../../hooks/useResumenDeLaFicha';
import { diaYMes, euros, haceCuanto } from './fechasDeLaFicha';

/**
 * Por dónde va la persona, de un vistazo: prospecto → venta → cuotas → campus →
 * diploma. Cada etapa dice lo justo con datos reales; la primera sin terminar es la
 * de «ahora», y si tiene un problema (una cuota vencida, un campus sin entrar) su
 * círculo sale en rojo.
 */
interface Etapa { nombre: string; detalle: string; hecha: boolean; problema?: boolean }

export function etapasDeLaFicha(lead: Lead, r: Pick<ResumenDeLaFicha, 'ventas' | 'cuotas' | 'campus' | 'diplomas'>): Etapa[] {
  const venta = r.ventas[0];
  const etapas: Etapa[] = [];
  etapas.push({ nombre: 'Prospecto', detalle: `entró el ${diaYMes(lead.fecha_solicitud || lead.created_at)}`, hecha: true });

  etapas.push(venta
    ? { nombre: 'Venta', detalle: `${(venta.producto_contratado || '').split(/\s+(en|de)\s+/i)[0]} · ${euros(venta.importe_total)}`, hecha: true }
    : { nombre: 'Venta', detalle: lead.producto_nombre ? `interesado en ${lead.producto_nombre}` : 'sin venta', hecha: false });

  if (r.cuotas.length) {
    const pagadas = r.cuotas.filter(cuotaCobrada).length;
    const vencidas = r.cuotas.filter((c) => cuotaVencida(c)).length;
    etapas.push({
      nombre: 'Cuotas',
      // Lo vencido ya lo dicen la cabecera y la tarjeta de «Cobrar»: aquí solo el círculo rojo.
      detalle: `${pagadas} de ${r.cuotas.length} pagadas`,
      hecha: pagadas === r.cuotas.length,
      problema: vencidas > 0,
    });
  } else if (venta) {
    const pagada = Number(venta.importe_pagado || 0) >= Number(venta.importe_total || 0);
    etapas.push({ nombre: 'Cuotas', detalle: pagada ? 'pagada entera' : `${euros(venta.importe_pagado)} de ${euros(venta.importe_total)}`, hecha: pagada });
  } else {
    etapas.push({ nombre: 'Cuotas', detalle: 'cuando compre', hecha: false });
  }

  const cursos = (r.campus?.campus || []).flatMap((c) => c.cursos || []);
  const curso = cursos.find((c) => c.estado === 'activo') || cursos[0];
  if (curso) {
    const partes = [curso.ultimoAcceso ? `entró ${haceCuanto(curso.ultimoAcceso)}` : 'aún no ha entrado'];
    if (curso.progreso != null) partes.push(`${Math.round(curso.progreso)} %`);
    etapas.push({ nombre: 'Campus', detalle: curso.terminado ? 'terminado' : partes.join(' · '), hecha: curso.terminado, problema: curso.estado === 'sin_acceso' });
  } else {
    etapas.push({ nombre: 'Campus', detalle: venta ? 'sin acceso todavía' : 'cuando compre', hecha: false });
  }

  // En ISEIE la ficha no trae el diploma (ver useResumenDeLaFicha): sin esa etapa.
  const diploma = r.diplomas[0];
  if (DIPLOMA_EN_LA_FICHA && diploma) {
    const l = leerDiplomaDeLaFicha(diploma);
    etapas.push({ nombre: 'Diploma', detalle: l.rotulo.toLowerCase(), hecha: Boolean(diploma.nexpediente) });
  } else if (DIPLOMA_EN_LA_FICHA) {
    etapas.push({ nombre: 'Diploma', detalle: 'cuando termine', hecha: false });
  }
  return etapas;
}

export default function FichaEtapas({ lead, resumen }: { lead: Lead; resumen: ResumenDeLaFicha }) {
  const etapas = etapasDeLaFicha(lead, resumen);
  const ahora = etapas.findIndex((e) => !e.hecha);
  return (
    <ol aria-label="Por dónde va" className="flex overflow-x-auto border-b border-border px-6 py-3.5">
      {etapas.map((e, i) => {
        const esAhora = i === ahora;
        return (
          <li key={e.nombre} aria-current={esAhora ? 'step' : undefined} className="flex min-w-[150px] flex-1 items-center gap-2.5 text-[13px]">
            <span
              className={cn(
                'grid h-5 w-5 flex-none place-items-center rounded-full border-[1.5px] border-border bg-card',
                e.hecha && 'border-foreground bg-foreground text-background',
                esAhora && e.problema && 'border-destructive shadow-[0_0_0_3px_hsl(var(--destructive-soft))]',
                esAhora && !e.problema && 'border-foreground',
              )}
              aria-hidden="true"
            >
              {e.hecha && <Check size={12} weight="bold" />}
            </span>
            <div className="min-w-0">
              <div className="font-medium">{e.nombre}<span className="sr-only">{e.hecha ? ' (hecho)' : esAhora ? ' (ahora)' : ''}</span></div>
              <div className="truncate text-xs text-tenue">{e.detalle}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
