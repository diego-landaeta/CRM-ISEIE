/**
 * El dossier que genera la propia web: la ficha del programa con `?folleto=pdf`.
 * Se usa cuando el programa no tiene un PDF subido al CRM. Solo en las webs
 * donde está comprobado que lo genera; otra se añade en DOSSIER_WEB_HOSTS.
 */
const HOSTS = ['iseie.com', 'fr.iseie.com', 'ie.iseie.com'];

const permitidos = () => (process.env.DOSSIER_WEB_HOSTS
  ? process.env.DOSSIER_WEB_HOSTS.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
  : HOSTS);

/** El enlace al dossier de la web, o null si la ficha no tiene enlace o es de otra web. */
export function dossierDeLaWeb(urlInfo) {
  let u;
  try { u = new URL(String(urlInfo || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || !permitidos().includes(u.hostname.toLowerCase().replace(/^www\./, ''))) return null;
  if (u.pathname === '/') return null; // la portada no es la ficha de un programa
  u.hash = '';
  u.searchParams.set('folleto', 'pdf');
  return u.toString();
}
