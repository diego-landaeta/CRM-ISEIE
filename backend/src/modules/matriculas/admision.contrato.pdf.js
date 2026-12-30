import fs from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import iseieEs1 from './contrato/iseie-es-1.js';

/**
 * EL CONTRATO DE ADMISIÓN, HECHO AL MOMENTO (Diego, 28/12/2026: «deben ser generados al
 * momento […] lo único que ocupa espacio es la firma»). La web lo mandaba en PDF, 7,5 MB
 * cada uno, casi todo logo; aquí se vuelve a montar con lo que rellenó el alumno y su firma.
 *
 * Es el `generarPDF` de la web, con las mismas medidas (en mm) y en el mismo orden.
 */
export const PLANTILLAS = { [iseieEs1.clave]: iseieEs1 };

// Los nombres que la web usa para poner «Doña»; con los demás pone «Don». Se copia tal
// cual: el contrato tiene que decir lo mismo que el que se firmó.
const DONA = new Set(['maria', 'ana', 'carmen', 'laura', 'lucia', 'paula', 'elena', 'sara', 'sofia', 'andrea', 'marta', 'clara', 'rosa', 'isabel', 'julia', 'patricia', 'monica', 'susana', 'gabriela', 'alejandra', 'valentina', 'camila', 'fernanda', 'daniela', 'natalia', 'carolina', 'victoria', 'adriana', 'mariana', 'diana', 'elizabeth', 'alexandra']);

const imagen = (nombre) => fs.readFile(new URL(`./contrato/${nombre}`, import.meta.url));
const MM = 72 / 25.4;
const ANCHO = 210, ALTO = 297, MARGEN = 25, UTIL = ANCHO - MARGEN * 2;

/**
 * `datos`: { nombre, apellidos, docTipo, docNumero, direccion, ciudad, pais, cp, programa }.
 * `fecha`: 'AAAA-MM-DD', la que lleva el contrato firmado. `firma`: Buffer PNG o JPG, o null.
 */
export async function generarContrato({ plantilla, datos, fecha, firma = null }) {
  const p = PLANTILLAS[plantilla];
  if (!p) throw new Error(`No existe la plantilla de contrato «${plantilla}»`);
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(await imagen('logo.png'));
  const sello = await pdf.embedPng(await imagen('sello.png'));
  const trazo = firma && (firma[0] === 0xff ? await pdf.embedJpg(firma) : await pdf.embedPng(firma));
  pdf.setTitle('Contrato de prestación de servicios de enseñanza');

  let hoja, y;
  const medir = (t, tam, f) => f.widthOfTextAtSize(t, tam) / MM;
  const poner = (img, x, arriba, an, al, opacity = 1) => hoja.drawImage(img, { x: x * MM, y: (ALTO - arriba - al) * MM, width: an * MM, height: al * MM, opacity });
  const linea = (x1, x2, yy, grosor) => hoja.drawLine({ start: { x: x1 * MM, y: (ALTO - yy) * MM }, end: { x: x2 * MM, y: (ALTO - yy) * MM }, thickness: grosor * MM, color: rgb(0, 0, 0) });
  const escribir = (t, x, tam, f = normal) => hoja.drawText(t, { x: x * MM, y: (ALTO - y) * MM, size: tam, font: f });
  const centrar = (t, tam, f = negrita) => escribir(t, (ANCHO - medir(t, tam, f)) / 2, tam, f);
  const nuevaHoja = (desde = MARGEN) => { hoja = pdf.addPage([ANCHO * MM, ALTO * MM]); y = desde; poner(logo, 15, 40, 180, 220, 0.08); };
  const cabe = (alto) => { if (y + alto > ALTO - MARGEN) nuevaHoja(); };

  const partir = (t, tam, ancho, f = normal) => {
    const lineas = [''];
    for (const palabra of t.trim().split(/\s+/)) {
      const con = lineas.at(-1) ? `${lineas.at(-1)} ${palabra}` : palabra;
      if (lineas.at(-1) && medir(con, tam, f) > ancho) lineas.push(palabra); else lineas[lineas.length - 1] = con;
    }
    return lineas;
  };
  const justificar = (lineas, tam) => {
    const alto = tam * 0.55;
    lineas.forEach((l, i) => {
      cabe(alto + 2);
      const palabras = l.split(' ');
      if (i === lineas.length - 1 || palabras.length < 2) escribir(l, MARGEN, tam);
      else {
        const hueco = (UTIL - palabras.reduce((s, w) => s + medir(w, tam, normal), 0)) / (palabras.length - 1);
        let x = MARGEN;
        for (const w of palabras) { escribir(w, x, tam); x += medir(w, tam, normal) + hueco; }
      }
      y += alto;
    });
    y += 4;
  };
  const parrafo = (t) => justificar(partir(t, 10, UTIL), 10);
  const clausula = (n, t) => {
    const alto = 10 * 0.55;
    cabe(Math.min((partir(t, 10, UTIL).length + 1) * alto + 6, alto * 4 + 10));
    const numero = `${n}.-`;
    const ancho = medir(numero, 10, negrita);
    escribir(numero, MARGEN, 10, negrita);
    const [primera] = partir(t, 10, UTIL - ancho - 2);
    escribir(primera, MARGEN + ancho + 1, 10);
    y += alto;
    const resto = t.trim().replace(/\s+/g, ' ').slice(primera.length).trim();
    if (resto) justificar(partir(resto, 10, UTIL), 10); else y += 4;
  };

  const d = Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, String(v ?? '')]));
  const trato = DONA.has(d.nombre.trim().split(' ')[0].toLowerCase()) ? 'Doña' : 'Don';

  nuevaHoja(40);
  centrar('Contrato Prestación de servicios de enseñanza', 14); y += 18;
  centrar('REUNIDOS', 12);
  const an = medir('REUNIDOS', 12, negrita);
  linea((ANCHO - an) / 2, (ANCHO + an) / 2, y + 1, 0.5); y += 15;
  escribir('De una parte,', MARGEN, 10); y += 10;
  parrafo(p.empresa); y += 10;
  escribir('Y de la otra,', MARGEN, 10); y += 10;
  parrafo(`El/La alumno/a ${trato} ${d.nombre} ${d.apellidos}, con ${d.docTipo} (${d.docNumero}), mayor de edad, en su propio nombre y representación y domicilio en ${d.direccion}, ${d.ciudad}, ${d.pais}, código postal nº ${d.cp} (El alumno)`);
  y += 14;
  parrafo(p.capacidad); y += 10;
  centrar('CLAUSULAS', 12); y += 12;
  clausula('PRIMERA', p.primera); y += 8;
  clausula('SEGUNDA', ` Que el alumno/a desea recibir dichos servicios docentes y realizar el curso (${d.programa.toLowerCase()}) con arreglo a las siguientes condiciones:`);

  if (y > MARGEN + 20) nuevaHoja();
  centrar('CONDICIONES GENERALES Y ESPECIALES', 12); y += 15;
  for (const c of p.clausulas) { clausula(c.n, c.t); y += 6; }

  y += 8; cabe(80);
  centrar('CONSENTIMIENTO EXPRESO DE INICIO INMEDIATO', 12); y += 12;
  const cons = partir(p.consentimiento, 10, UTIL - 8);
  const caja = cons.length * 5.5 + 8;
  cabe(caja + 18);
  hoja.drawRectangle({ x: (MARGEN - 2) * MM, y: (ALTO - (y - 4) - caja) * MM, width: (UTIL + 4) * MM, height: caja * MM, borderColor: rgb(0.47, 0.47, 0.47), borderWidth: 0.4 * MM });
  y += 2;
  for (const l of cons) { escribir(l, MARGEN + 2, 10); y += 5.5; }
  y += 8;
  cabe(20);
  escribir('Firma del alumno/a (consentimiento de inicio inmediato): ', MARGEN, 10);
  if (trazo) poner(trazo, MARGEN + 95, y - 8, 32, 12);
  linea(MARGEN + 95, MARGEN + 160, y + 2, 0.3);

  nuevaHoja();
  centrar('ANEXO: Condiciones de Matriculación', 14); y += 14;
  for (const s of p.condiciones) {
    cabe(8);
    for (const l of partir(s.h, 11, UTIL, negrita)) { cabe(6); escribir(l, MARGEN, 11, negrita); y += 6; }
    y += 2; parrafo(s.b); y += 4;
  }

  cabe(60); y += 20;
  const [a, m, dia] = fecha.split('-');
  centrar(`En Valencia a ${dia} de ${p.meses[+m - 1]} de ${a}`, 10, normal); y += 25;
  cabe(50);
  if (trazo) poner(trazo, MARGEN, y - 20, 45, 20);
  linea(MARGEN, MARGEN + 45, y + 2, 0.3);
  poner(sello, ANCHO - MARGEN - 33, y + 10, 28, 28);
  y += 7;
  escribir('El alumno/a', MARGEN + 10, 9, negrita);
  escribir('Por ISEIE INNOVATION SCHOOL SL', ANCHO - MARGEN - 45, 9, negrita);
  return Buffer.from(await pdf.save());
}
