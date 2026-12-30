/*
  LAS REGLAS, SIN BASE DE DATOS (CRM#1714): si un prospecto encaja y cuál gana.
*/

const LISTAS = [
  // [condición, dato del prospecto, cómo se dice si no encaja]
  ['paises', 'pais', 'No es de los países de la regla'],
  ['canales', 'canal', 'No viene de los orígenes de la regla'],
  ['productos', 'producto_id', 'No pide las formaciones de la regla'],
  ['gestoras', 'gestora_id', 'No es de las gestoras de la regla'],
];

/** null si encaja; si no, el motivo en una frase. Una lista vacía no limita. */
export function porQueNoEncaja(condiciones, prospecto) {
  for (const [lista, dato, motivo] of LISTAS) {
    const valores = condiciones?.[lista];
    if (!Array.isArray(valores) || !valores.length) continue;
    const suyo = prospecto?.[dato];
    if (suyo === null || suyo === undefined || !valores.map(String).includes(String(suyo))) return motivo;
  }
  return null;
}

const cuantas = (r) => LISTAS.filter(([lista]) => r.condiciones?.[lista]?.length).length;

/**
 * La que actúa: UNA por prospecto, para que no reciba dos respuestas. Gana la
 * más concreta (más condiciones puestas); a igualdad, la más antigua.
 */
export function elegirRegla(reglas, prospecto) {
  return reglas
    .filter((r) => !porQueNoEncaja(r.condiciones, prospecto))
    .sort((x, y) => cuantas(y) - cuantas(x) || Number(x.id) - Number(y.id))[0] || null;
}

const HUECO = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Los huecos de la plantilla que saldrían en blanco con este prospecto. */
export function huecosVacios(texto, contexto) {
  const vacios = new Set();
  for (const [, ruta] of String(texto || '').matchAll(HUECO)) {
    const valor = ruta.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), contexto);
    if (valor === undefined || valor === null || valor === '') vacios.add(ruta);
  }
  return [...vacios];
}
