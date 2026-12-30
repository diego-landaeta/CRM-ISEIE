import { useEffect, useState } from 'react';

/** El tema elegido en el CRM: la clase que pone ThemeContext en <html>, no el del ordenador. */
export function temaOscuro() {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

/** Lo mismo, y se entera al cambiar de tema. Para gráficas, que piden el color en JS. */
export function useTemaOscuro() {
  const [oscuro, setOscuro] = useState(temaOscuro);
  useEffect(() => {
    const mirar = () => setOscuro(temaOscuro());
    mirar();
    const ob = new MutationObserver(mirar);
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => ob.disconnect();
  }, []);
  return oscuro;
}
