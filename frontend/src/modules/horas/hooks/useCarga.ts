import { useCallback, useEffect, useRef, useState } from 'react';

/** Una lectura con sus tres estados: cargando (`datos === null`), error y datos. */
export function useCarga<T>(leer: () => Promise<{ data?: T }>, deps: unknown[]) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const turno = useRef(0);

  // `callado`: tras guardar algo, se relee sin vaciar la pantalla.
  const cargar = useCallback(async (callado = false) => {
    const mio = ++turno.current;
    if (!callado) setDatos(null);
    setError(false);
    try {
      const r = await leer();
      if (mio === turno.current) setDatos(r.data as T);
    } catch {
      if (mio === turno.current) setError(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { cargar(); }, [cargar]);
  return { datos, error, recargar: () => cargar(), releer: () => cargar(true) };
}
