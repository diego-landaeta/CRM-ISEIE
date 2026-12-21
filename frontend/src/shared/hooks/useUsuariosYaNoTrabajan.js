import { useEffect, useState } from 'react';
import client from '@/shared/api/client';

// Cache a nivel de módulo: muchos listados montan este hook a la vez (Ventas,
// Prospectos, Clientes, Facturas...) y todos piden lo mismo. Una sola petición
// por carga de página, no una por componente.
let cache = null;
let enVuelo = null;

async function cargar() {
  if (cache) return cache;
  if (!enVuelo) {
    enVuelo = client.get('/users/ya-no-trabajan')
      .then((res) => {
        cache = new Set(res?.data || []);
        return cache;
      })
      .catch(() => {
        enVuelo = null;
        return new Set();
      });
  }
  return enVuelo;
}

/**
 * Ids de usuarios marcados "ya no trabaja aquí" (CRM#1431/CRM-ISEIE#1022),
 * para pintar su nombre en gris en ventas/prospectos ya asignados sin tener
 * que tocar la consulta de cada listado.
 */
export default function useUsuariosYaNoTrabajan() {
  const [ids, setIds] = useState(cache || new Set());

  useEffect(() => {
    let vivo = true;
    cargar().then((s) => { if (vivo) setIds(s); });
    return () => { vivo = false; };
  }, []);

  return ids;
}