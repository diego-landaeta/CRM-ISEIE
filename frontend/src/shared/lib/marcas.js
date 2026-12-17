// La MARCA de cada campus: solo el símbolo de su logo, recortado en cuadrado
// (frontend/public/projects/marcas/<slug>.webp). Es lo que cabe y se lee en un
// azulejo de 24-48 px; el logotipo apaisado de la web no se lee ahí.
// Gemela de getMarcaLocal (shared/lib/projectLogos.js) del 360. ICTESS US
// comparte la marca de ICTESS.
// La base sale de Vite y no del cliente de la API: muchas pruebas simulan el cliente.
export const BASE_MARCAS = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

const MARCAS = ['iseie', 'academia-ia', 'ictess', 'psiko-aprende'];
const MARCA_DE = { 'ictess-us': 'ictess' };

export function getMarcaLocal(slug) {
  if (!slug) return null;
  const clave = MARCA_DE[slug] || slug;
  return MARCAS.includes(clave) ? `${BASE_MARCAS}/projects/marcas/${clave}.webp` : null;
}
