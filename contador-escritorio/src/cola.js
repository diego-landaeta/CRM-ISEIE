import fs from 'node:fs';
import path from 'node:path';

/**
 * Lo que falta por subir, en el disco: si se corta la red o se cierra el
 * programa, sigue ahí. Un fichero por envío, con el id del envío: repetirlo no
 * duplica. Cada cuenta tiene su carpeta, para que nada suba con la clave de otra.
 */
export class Cola {
  constructor(carpeta) {
    this.carpeta = carpeta;
    for (const c of ['tramos', 'capturas', 'apartados']) fs.mkdirSync(path.join(carpeta, c), { recursive: true });
  }

  ruta(...partes) { return path.join(this.carpeta, ...partes); }

  // Primero a un temporal y luego el cambio de nombre: un corte no deja medio fichero.
  escribir(fichero, contenido) {
    fs.writeFileSync(`${fichero}.tmp`, contenido);
    fs.renameSync(`${fichero}.tmp`, fichero);
  }

  leer(fichero) {
    try { return JSON.parse(fs.readFileSync(fichero, 'utf8')); } catch { return null; }
  }

  lista(tipo) {
    return fs.readdirSync(this.ruta(tipo)).filter((n) => n.endsWith('.json'))
      .map((n) => this.leer(this.ruta(tipo, n))).filter(Boolean)
      .sort((a, b) => String(a.inicio || a.momento).localeCompare(String(b.inicio || b.momento)));
  }

  /** El tramo en marcha, para cerrarlo si el programa se cae. */
  guardarActual(t) {
    if (t) this.escribir(this.ruta('actual.json'), JSON.stringify(t));
    else fs.rmSync(this.ruta('actual.json'), { force: true });
  }

  actual() { return this.leer(this.ruta('actual.json')); }

  /** El último estado de cada tramo pisa al anterior. */
  ponerTramo(t) { this.escribir(this.ruta('tramos', `${t.id}.json`), JSON.stringify(t)); }

  ponerCaptura(c, imagen) {
    if (imagen?.length) this.escribir(this.ruta('capturas', `${c.id}.webp`), imagen);
    this.escribir(this.ruta('capturas', `${c.id}.json`), JSON.stringify(c));
  }

  imagen(id) {
    try { return fs.readFileSync(this.ruta('capturas', `${id}.webp`)); } catch { return Buffer.alloc(0); }
  }

  quitar(tipo, id) {
    for (const ext of ['json', 'webp']) fs.rmSync(this.ruta(tipo, `${id}.${ext}`), { force: true });
  }

  /** Lo rechazado se anota con su motivo; la imagen no se conserva. */
  apartar(tipo, envio, motivo) {
    this.escribir(this.ruta('apartados', `${envio.id}.json`), JSON.stringify({ ...envio, tipo, motivo }));
    this.quitar(tipo, envio.id);
  }

  /** Quita las capturas de un tramo hechas después de su final (rato sin actividad). */
  descartarDespues(tramoId, fin) {
    for (const c of this.lista('capturas')) {
      if (c.tramo_id === tramoId && c.momento > fin) this.quitar('capturas', c.id);
    }
  }

  pendientes() { return this.lista('tramos').length + this.lista('capturas').length; }
}
