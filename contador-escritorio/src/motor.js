import crypto from 'node:crypto';

/**
 * El contador, sin nada de Electron: se le da la hora, los segundos sin
 * actividad y cómo hacer una captura, y él lleva el tramo. `latido()` se llama
 * cada segundo.
 *
 * Reglas: nada se registra parado; a los `pausa_min` sin actividad se para y ese
 * rato no cuenta; si el equipo se suspende, tampoco; una captura por ventana de
 * `cada_min` minutos, en un momento al azar.
 */
const SALTO_MS = 90_000; // sin latidos tanto rato: el equipo estaba suspendido
const MAX_TRAMO_MS = 24 * 3600_000 - 60_000;
const ENVIO_MS = 60_000;
const GUARDADO_MS = 10_000;

export const nuevoId = () => crypto.randomBytes(16).toString('hex');
const iso = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString();

export class Motor {
  constructor({ cola, ahora = Date.now, inactivo, capturar, azar = Math.random, avisar = () => {} }) {
    Object.assign(this, { cola, ahora, inactivo, capturar, azar, avisar });
    this.ajustes = { capturas: 'completas', cada_min: 1, pausa_min: 5 };
    this.tramo = null;
    this.ventana = null;
    // Si el programa se cerró de golpe, el tramo que quedó abierto se cierra donde iba.
    const huerfano = cola.actual();
    if (huerfano) {
      if (huerfano.fin > huerfano.inicio) cola.ponerTramo({ ...huerfano, abierto: false });
      cola.guardarActual(null);
    }
  }

  get grabando() { return Boolean(this.tramo); }

  get segundos() { return this.tramo ? Math.floor((this.ahora() - this.tramo.desde) / 1000) : 0; }

  iniciar({ tareaId = null, projectId = null, nota = '' } = {}) {
    if (this.tramo) this.parar();
    const t = Math.floor(this.ahora() / 1000) * 1000;
    this.tramo = { id: nuevoId(), tareaId, projectId, nota, desde: t, ultimo: t, guardado: t, enviado: t };
    this.nuevaVentana(t);
  }

  datos(fin, abierto) {
    const { id, tareaId, projectId, nota, desde } = this.tramo;
    return { id, tarea_id: tareaId, project_id: projectId, nota, inicio: iso(desde), fin: iso(fin), abierto };
  }

  nuevaVentana(t) {
    const largo = this.ajustes.cada_min * 60_000;
    this.ventana = { desde: t, hasta: t + largo, foto: t + Math.floor(this.azar() * (largo - 5000)), hecha: false, imagen: null, momento: null, vivos: 0, activos: 0 };
  }

  cerrarVentana(fin) {
    const v = this.ventana;
    const segundos = Math.round((Math.min(fin, v.hasta) - v.desde) / 1000);
    const momento = v.momento ?? v.desde;
    if (segundos >= 10 && momento <= fin) {
      this.cola.ponerCaptura({
        id: nuevoId(), tramo_id: this.tramo.id, momento: iso(momento), segundos,
        actividad: v.vivos ? Math.round((100 * v.activos) / v.vivos) : 0, programa: '',
      }, v.imagen);
    }
    this.ventana = null;
  }

  /** Para el contador; `fin` es anterior a ahora si hubo un rato sin actividad. */
  parar(fin = this.ahora()) {
    if (!this.tramo) return;
    const hasta = Math.max(this.tramo.desde, Math.floor(fin / 1000) * 1000);
    if (this.ventana) this.cerrarVentana(hasta);
    this.cola.descartarDespues(this.tramo.id, iso(hasta));
    // Un tramo de menos de un segundo no llega a contar.
    if (hasta > this.tramo.desde) this.cola.ponerTramo(this.datos(hasta, false));
    // Si el CRM ya lo tiene abierto (nadie tocó nada desde el principio), se le cierra en un segundo.
    else if (this.tramo.enviado > this.tramo.desde) this.cola.ponerTramo(this.datos(this.tramo.desde + 1000, false));
    else this.cola.quitar('tramos', this.tramo.id);
    this.cola.guardarActual(null);
    this.tramo = null;
  }

  async latido() {
    if (!this.tramo) return;
    const t = this.ahora();
    const antes = this.tramo.ultimo;
    if (t - antes > SALTO_MS || t < antes) {
      this.parar(antes);
      this.avisar('suspendido');
      return;
    }
    this.tramo.ultimo = t;
    const quieto = await this.inactivo();
    if (!this.tramo) return;
    if (quieto >= this.ajustes.pausa_min * 60) {
      this.parar(t - quieto * 1000);
      this.avisar('inactivo');
      return;
    }
    if (t - this.tramo.desde >= MAX_TRAMO_MS) {
      const seguir = this.tramo;
      this.parar(t);
      this.iniciar(seguir);
      return;
    }
    const v = this.ventana;
    v.vivos += 1;
    if (quieto < 1) v.activos += 1;
    if (!v.hecha && t >= v.foto) {
      v.hecha = true;
      v.momento = t;
      if (this.ajustes.capturas !== 'sin') {
        const tramo = this.tramo;
        const imagen = await this.capturar(this.ajustes.capturas).catch(() => null);
        if (this.tramo !== tramo || this.ventana !== v) return;
        v.imagen = imagen;
      }
    }
    if (t >= v.hasta) {
      this.cerrarVentana(t);
      this.nuevaVentana(t);
    }
    if (t - this.tramo.guardado >= GUARDADO_MS) {
      this.tramo.guardado = t;
      this.cola.guardarActual(this.datos(t, true));
    }
    if (t - this.tramo.enviado >= ENVIO_MS) {
      this.tramo.enviado = t;
      this.cola.ponerTramo(this.datos(t, true));
      this.avisar('enviar');
    }
  }
}
