import { useCallback, useEffect, useRef, useState } from 'react';
import usePermission from '@/shared/hooks/usePermission';
import { conversionsApi, type Conversion, type Installment } from '@/modules/conversions/api/conversions.api';
import { avanceMoodleApi, type AvanceMoodle } from '@/modules/clients/api/avanceMoodle.api';
import type { DiplomaDeLaFicha } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';

/**
 * Lo que la ficha enseña arriba y a la izquierda de cómo va la persona: su venta, sus
 * cuotas, su campus y su diploma. Cada cosa con el mismo permiso que su pantalla, y
 * nada de esto tumba la ficha: si una petición falla, esa parte sale vacía.
 *
 * En ISEIE no hay diploma en la ficha (no existe `/leads/:id/diploma`): ese trozo
 * de la gemela de CRM#1441 no se trae y `diplomas` va siempre vacío.
 *
 * El campus solo se pregunta si hay venta: a un prospecto que no ha comprado no se le
 * busca en Moodle (cada lectura es una llamada al campus).
 */
/** En ISEIE la ficha no enseña el diploma (ver arriba): ni etapa, ni línea, ni sección. */
export const DIPLOMA_EN_LA_FICHA = false;

export interface ResumenDeLaFicha {
  cargando: boolean;
  ventas: Conversion[];
  /** Las cuotas de la venta más reciente, por número. */
  cuotas: Installment[];
  campus: AvanceMoodle | null;
  diplomas: DiplomaDeLaFicha[];
  recargar: () => void;
}

export function useResumenDeLaFicha(leadId: number | null | undefined): ResumenDeLaFicha {
  const { can } = usePermission();
  const veVentas = can('conversions.view');
  const [ventas, setVentas] = useState<Conversion[]>([]);
  const [cuotas, setCuotas] = useState<Installment[]>([]);
  const [campus, setCampus] = useState<AvanceMoodle | null>(null);
  const [diplomas] = useState<DiplomaDeLaFicha[]>([]);
  const [cargando, setCargando] = useState(false);
  // Que la respuesta de otra ficha (al navegar rápido) no pise la de esta.
  const peticion = useRef(0);

  const cargar = useCallback(async () => {
    if (!leadId) return;
    const mia = ++peticion.current;
    const vigente = () => peticion.current === mia;
    setCargando(true);
    try {
      const rv = veVentas ? await conversionsApi.byLead(leadId).catch(() => null) : null;
      if (!vigente()) return;
      const lista = Array.isArray(rv?.data) ? rv!.data : [];
      setVentas(lista);
      const ultima = lista[0];
      // Cada cosa se enseña al llegar: el campus puede tardar segundos y las cuotas no lo esperan.
      await Promise.all([
        (ultima ? conversionsApi.listInstallments(ultima.id).catch(() => null) : Promise.resolve(null)).then((rc) => {
          if (vigente()) setCuotas((Array.isArray(rc?.data) ? rc!.data : []).slice().sort((x, y) => Number(x.numero) - Number(y.numero)));
        }),
        (lista.length ? avanceMoodleApi.delAlumno(leadId).catch(() => null) : Promise.resolve(null)).then((rm) => {
          if (vigente()) setCampus(rm?.data || null);
        }),
      ]);
    } finally {
      if (vigente()) setCargando(false);
    }
  }, [leadId, veVentas]);

  useEffect(() => {
    setVentas([]); setCuotas([]); setCampus(null);
    cargar();
  }, [cargar]);

  return { cargando, ventas, cuotas, campus, diplomas, recargar: cargar };
}

/** Una cuota está cobrada si tiene fecha de cobro. */
export const cuotaCobrada = (c: Installment) => Boolean(c.fecha_cobro);

/** Vencida: sin cobrar y con la fecha ya pasada (el día de hoy aún no cuenta). */
export function cuotaVencida(c: Installment, hoy = new Date()) {
  if (cuotaCobrada(c) || !c.fecha_vencimiento) return false;
  const d = new Date(String(c.fecha_vencimiento).slice(0, 10) + 'T23:59:59');
  return d.getTime() < hoy.getTime();
}
