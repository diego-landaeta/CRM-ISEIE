import { useEffect, useState } from 'react';

/**
 * ¿Por debajo del PC (`lg`, 1024 px)? Lo contrario de `useEsPC`, pero preguntado al
 * revés a propósito: donde el navegador no sabe medir (las pruebas), sale `false` y
 * se pinta lo del PC, que es lo que esas pruebas recorren.
 */
const MOVIL = '(max-width: 1023.98px)';

export default function useEsMovil() {
  const mq = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(MOVIL) : null);
  const [esMovil, setEsMovil] = useState(() => !!mq()?.matches);
  useEffect(() => {
    const m = mq();
    if (!m?.addEventListener) return undefined;
    const alCambiar = () => setEsMovil(m.matches);
    m.addEventListener('change', alCambiar);
    return () => m.removeEventListener('change', alCambiar);
  }, []);
  return esMovil;
}
