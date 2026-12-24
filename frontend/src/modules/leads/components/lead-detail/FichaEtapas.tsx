import type { Lead } from '@/shared/types';
import Etapas, { type Etapa } from '@/shared/components/ui/Etapas';
import { conMayuscula } from '@/shared/lib/fechas';
import { leerDiplomaDeLaFicha } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';
import { DIPLOMA_EN_LA_FICHA, cuotaCobrada, cuotaVencida, type ResumenDeLaFicha } from '../../hooks/useResumenDeLaFicha';
import { diaYMes, euros, haceCuanto } from './fechasDeLaFicha';

/**
 * Por dónde va la persona, de un vistazo: prospecto → venta → cuotas → campus →
 * diploma. Cada etapa dice lo justo con datos reales; la primera sin terminar es la
 * de «ahora», y si tiene un problema (una cuota vencida, un campus sin entrar) su
 * círculo sale en rojo.
 */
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
  return etapas.map((e) => ({ ...e, detalle: conMayuscula(e.detalle) }));
}

export default function FichaEtapas({ lead, resumen }: { lead: Lead; resumen: ResumenDeLaFicha }) {
  return <Etapas etapas={etapasDeLaFicha(lead, resumen)} />;
}
