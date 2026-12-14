/*
  El campus de Certifex de un proyecto del CRM (Diego, 10/12/2026: en Academia IA el
  panel de Diplomas enseñaba «todo Psiko Aprende»). La MISMA regla que el servidor
  (`proyectosDeCentro`, certifex.programa.js): nombre o slug iguales sin tildes,
  mayúsculas ni signos; y, si ningún proyecto coincide exacto, el que empieza igual.
  «ICTESS» no se lleva a «ICTESS US» porque ICTESS ya coincide exacto.
*/
export interface ProyectoLite { id: number | string | null; nombre?: string | null; slug?: string | null }
export interface CentroLite { codigo: string; moodleUrl?: string | null }

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const compacto = (s: unknown) => norm(s).replace(/ /g, '');

/** Los proyectos que corresponden a un campus de Certifex. */
export function proyectosDeCentro<P extends ProyectoLite>(centro: string, proyectos: P[]): P[] {
  const c = compacto(centro);
  if (!c) return [];
  const exactos = proyectos.filter((p) => compacto(p.nombre) === c || compacto(p.slug) === c);
  if (exactos.length) return exactos;
  return proyectos.filter((p) => compacto(p.nombre).startsWith(c) || compacto(p.slug).startsWith(c));
}

/** El campus de Certifex de ese proyecto, o null si no tiene. */
export function centroDelProyecto<C extends CentroLite>(campus: C[] | null | undefined, proyectoId: number | string | null | undefined, proyectos: ProyectoLite[]): C | null {
  if (!campus?.length || proyectoId == null) return null;
  return campus.find((c) => proyectosDeCentro(c.codigo, proyectos).some((p) => Number(p.id) === Number(proyectoId))) ?? null;
}
