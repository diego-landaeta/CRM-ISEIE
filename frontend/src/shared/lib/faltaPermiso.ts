import { useEffect, useState } from 'react';
import client from '@/shared/api/client';
import usePermission from '@/shared/hooks/usePermission';

/*
  LO QUE NO SE PUEDE HACER POR PERMISOS, DICHO CON SU NOMBRE (CRM#1341).

  Soporte ISEIE #7, #11 y #12: a Raquel le salía «solo el admin puede hacer
  descuento»; en otro caso no le salía el botón de borrar un duplicado y no
  sabía si era un fallo o un permiso. Ahora el botón sale deshabilitado y dice
  por qué, con el nombre del permiso del catálogo (nunca su clave) y quién lo da.

  La frase es LA MISMA que escribe el servidor en sus 403
  (`backend/src/shared/utils/faltaPermiso.js`): si cambia allí, cambia aquí.
  Los nombres salen del catálogo (`GET /permissions/catalogo`), leído una vez.
  Mismo fichero en el CRM del 360 (diego-landaeta/CRM#1341, paridad).
*/

export const QUIEN_LO_DA = 'Lo da un admin en Configuración › Usuarios, en tu ficha.';

type Catalogo = { secciones?: Array<{ recursos?: Array<{ acciones?: Array<{ clave: string; nombre: string }> }> }> };

let nombres: Record<string, string> | null = null;
let pidiendo: Promise<Record<string, string>> | null = null;

/** Los nombres del catálogo, una sola vez por sesión. Si falla, sin nombres (y se reintenta la próxima). */
export function cargarNombres(): Promise<Record<string, string>> {
  if (nombres) return Promise.resolve(nombres);
  if (!pidiendo) {
    pidiendo = client.get<Catalogo>('/permissions/catalogo')
      .then((r) => {
        const mapa: Record<string, string> = {};
        for (const s of r?.data?.secciones || []) {
          for (const rec of s.recursos || []) for (const a of rec.acciones || []) mapa[a.clave] = a.nombre;
        }
        nombres = mapa;
        return mapa;
      })
      .catch(() => ({}))
      .finally(() => { pidiendo = null; });
  }
  return pidiendo;
}

/** Para las pruebas: olvidar los nombres leídos. */
export function olvidarNombres() { nombres = null; pidiendo = null; }

/**
 * La frase entera, igual que la del servidor. `para`: lo que se quería hacer,
 * en infinitivo y en minúscula («editar esta venta»).
 */
export function textoFaltaPermiso(claves: string | string[], mapa: Record<string, string>, para?: string): string {
  const lista = (Array.isArray(claves) ? claves : [claves]).filter(Boolean);
  const conNombre = [...new Set(lista.filter((c) => mapa[c]).map((c) => mapa[c]))].map((n) => `«${n}»`);
  if (!conNombre.length) return `No tienes permiso para ${para || 'esto'}. Si lo necesitas, pídeselo a un admin (Configuración › Usuarios).`;
  const cuales = conNombre.length === 1 ? conNombre[0] : `${conNombre.slice(0, -1).join(', ')} o ${conNombre[conNombre.length - 1]}`;
  const cual = conNombre.length > 1 ? 'uno de estos permisos:' : 'el permiso';
  return `Para ${para || 'esto'} hace falta ${cual} ${cuales}. ${QUIEN_LO_DA}`;
}

/**
 * `porQueNo(claves, para)`: null si puede (con cualquiera de las claves); si no,
 * la frase con el nombre del permiso. Los nombres llegan al primer uso.
 */
export function usePorQueNo() {
  const { can } = usePermission();
  const [mapa, setMapa] = useState<Record<string, string>>(nombres || {});
  useEffect(() => {
    let vivo = true;
    if (!nombres) cargarNombres().then((m) => { if (vivo) setMapa(m); });
    return () => { vivo = false; };
  }, []);
  return (claves: string | string[], para?: string): string | null => {
    const lista = Array.isArray(claves) ? claves : [claves];
    return lista.some((c) => can(c)) ? null : textoFaltaPermiso(lista, mapa, para);
  };
}
