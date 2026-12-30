import { useCallback, useEffect, useState } from 'react';
import usePermission from '@/shared/hooks/usePermission';
import { campanasControlApi, type ControlDeCampanas, type Plataforma } from '../api/campanasControl.api';

/**
 * Si en este campus se pueden pausar y activar campañas de esa plataforma. Sin el
 * permiso no se pide nada: la pantalla queda como siempre.
 */
export function useControlCampanas(projectId: number | null | undefined, plataforma: Plataforma) {
  const { can } = usePermission();
  const puede = can('campanas_control.cambiar');
  const [control, setControl] = useState<ControlDeCampanas | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!puede || !projectId) { setControl(null); return; }
    setError(null);
    try {
      setControl(await campanasControlApi.ver(projectId));
    } catch (err) {
      setControl(null);
      setError((err as { data?: { error?: string } })?.data?.error || 'No se ha podido leer');
    }
  }, [puede, projectId]);
  useEffect(() => { setControl(null); cargar(); }, [cargar]);

  return { puede, puedeAjustar: can('campanas_control.ajustes'), activo: control?.activo?.[plataforma] === true, control, setControl, error, cargar };
}
