import { useEffect, useState } from 'react';

/**
 * ¿Se ve el menú fijo del PC (`lg`, 1024 px)? El mismo corte que AppLayout.
 * Lo que vive en el menú en el PC y en la barra de arriba en el móvil (la campana,
 * «Recorrido») se pinta en un solo sitio según esto, para que no salga dos veces.
 */
const PC = '(min-width: 1024px)';

export default function useEsPC() {
  const mq = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PC) : null);
  const [esPC, setEsPC] = useState(() => !!mq()?.matches);
  useEffect(() => {
    const m = mq();
    if (!m?.addEventListener) return undefined;
    const alCambiar = () => setEsPC(m.matches);
    m.addEventListener('change', alCambiar);
    return () => m.removeEventListener('change', alCambiar);
  }, []);
  return esPC;
}
