import { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, safeStorage, powerMonitor, desktopCapturer, session, screen } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Api, CRMS, urlDelCrm } from './api.js';
import { AVISO } from './aviso.js';
import { Cola } from './cola.js';
import { Motor } from './motor.js';
import { crearInactividad } from './inactividad.js';
import { sincronizar } from './sincronizar.js';

/**
 * El contador de horas. Mientras graba se ve siempre: icono rojo en la bandeja,
 * un rótulo «Grabando» encima de todo (no se puede cerrar) y el título.
 */
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(AQUI, 'ui', 'preload.cjs');
// En Wayland la pantalla se pide por el portal de PipeWire.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
if (!app.requestSingleInstanceLock()) app.quit();

const DATOS = app.getPath('userData');
const RUTA_CONFIG = path.join(DATOS, 'config.json');

let config = {};
let api = null;
let cola = null;
let motor = null;
let ventana = null;
let rotulo = null;
let capturador = null;
let bandeja = null;
let quieto = null;
let subiendo = false;
let ocupado = false;

const estado = {
  crms: CRMS.map(({ id, nombre }) => ({ id, nombre })), aviso: AVISO,
  conSesion: false, grabando: false, segundos: 0, hoy: 0, pendientes: 0, mensaje: null, inactividadFiable: true, servidor: null,
};

function leerConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(RUTA_CONFIG, 'utf8'));
    if (c.claveCifrada) c.clave = safeStorage.decryptString(Buffer.from(c.claveCifrada, 'base64'));
    return c;
  } catch {
    return {};
  }
}

function guardarConfig() {
  const { clave, claveCifrada: _vieja, ...fuera } = config;
  if (clave && safeStorage.isEncryptionAvailable()) fuera.claveCifrada = safeStorage.encryptString(clave).toString('base64');
  else if (clave) fuera.clave = clave;
  fs.writeFileSync(RUTA_CONFIG, JSON.stringify(fuera, null, 2), { mode: 0o600 });
}

/** Un punto de color hecho aquí, para no llevar imágenes. */
function punto([r, g, b]) {
  const lado = 32;
  const px = Buffer.alloc(lado * lado * 4);
  for (let y = 0; y < lado; y += 1) {
    for (let x = 0; x < lado; x += 1) {
      if ((x - 15.5) ** 2 + (y - 15.5) ** 2 <= 196) px.set([b, g, r, 255], (y * lado + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(px, { width: lado, height: lado });
}

const reloj = (s) => [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');

function pintar() {
  estado.grabando = Boolean(motor?.grabando);
  estado.segundos = motor?.segundos || 0;
  estado.pendientes = cola ? cola.pendientes() : 0;
  estado.servidor = config.servidor || null;
  const texto = estado.grabando ? `● Grabando ${reloj(estado.segundos)}` : 'Contador parado';
  ventana?.webContents.send('estado', estado);
  ventana?.setTitle(`${texto} · Contador de horas`);
  bandeja?.setToolTip(texto);
  if (bandeja && bandeja.grabando !== estado.grabando) {
    bandeja.grabando = estado.grabando;
    bandeja.setImage(punto(estado.grabando ? [220, 38, 38] : [120, 120, 120]));
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: texto.replace(/ \d.*/, ''), enabled: false },
      { label: 'Parar', enabled: estado.grabando, click: () => parar() },
      { label: 'Abrir', click: () => ventana.show() },
      { type: 'separator' },
      { label: 'Salir del programa', click: () => app.quit() },
    ]));
  }
  if (estado.grabando) mostrarRotulo(texto);
  else if (rotulo) { rotulo.destroy(); rotulo = null; }
}

function mostrarRotulo(texto) {
  if (!rotulo) {
    const { workArea } = screen.getPrimaryDisplay();
    rotulo = new BrowserWindow({
      width: 190, height: 34, x: workArea.x + workArea.width - 200, y: workArea.y + 8,
      frame: false, resizable: false, movable: true, minimizable: false, closable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, backgroundColor: '#b91c1c',
      webPreferences: { preload: PRELOAD },
    });
    rotulo.setAlwaysOnTop(true, 'screen-saver');
    rotulo.loadFile(path.join(AQUI, 'ui', 'rotulo.html'));
  }
  rotulo.webContents.send('estado', { texto });
}

const notificar = (cuerpo) => { if (Notification.isSupported()) new Notification({ title: 'Contador de horas', body: cuerpo }).show(); };

// ── Capturas ───────────────────────────────────────────────────────────────
// La pantalla se abre al iniciar y se suelta al parar: en Wayland se pregunta una vez.
async function abrirPantalla() {
  capturador = new BrowserWindow({ show: false, webPreferences: { preload: PRELOAD, backgroundThrottling: false } });
  await capturador.loadFile(path.join(AQUI, 'ui', 'capturador.html'));
  await capturador.webContents.executeJavaScript('abrir()', true);
}

function cerrarPantalla() {
  capturador?.destroy();
  capturador = null;
}

async function capturar(modo) {
  if (!capturador) return null;
  const datos = await capturador.webContents.executeJavaScript(`capturar(${JSON.stringify(modo === 'borrosas')})`);
  return datos ? Buffer.from(datos) : null;
}

// ── El CRM ─────────────────────────────────────────────────────────────────
function abrirCuenta() {
  // Cada cuenta, su carpeta: lo pendiente de una nunca sube con la clave de otra.
  const cuenta = crypto.createHash('sha256').update(`${config.crm}|${config.email}`).digest('hex').slice(0, 16);
  cola = new Cola(path.join(DATOS, 'cuentas', cuenta));
  motor = new Motor({ cola, inactivo: () => quieto.medir(), capturar, avisar });
  if (config.servidor) motor.ajustes = ajustesDe(config.servidor);
}

const ajustesDe = (s) => ({ capturas: s.capturas, cada_min: s.cada_min, pausa_min: s.pausa_min });

function avisar(que) {
  if (que === 'enviar') { subir(); return; }
  cerrarPantalla();
  const texto = que === 'inactivo' ? 'Parado por inactividad: ese rato no cuenta.' : 'Parado: el equipo estaba suspendido.';
  estado.mensaje = texto;
  notificar(texto);
  subir();
  pintar();
}

async function leerServidor() {
  const s = await api.estado();
  config.servidor = s;
  estado.hoy = s.hoy;
  if (motor) motor.ajustes = ajustesDe(s);
  guardarConfig();
}

function sinAcceso(mensaje) {
  parar();
  estado.conSesion = false;
  estado.mensaje = `${mensaje} Vuelve a entrar; lo pendiente no se pierde.`;
  notificar(estado.mensaje);
}

async function subir() {
  if (subiendo || !estado.conSesion) return;
  subiendo = true;
  try {
    const r = await sincronizar(cola, api);
    if (r.hoy !== null) estado.hoy = r.hoy;
    if (r.apartados) estado.mensaje = 'El CRM ha rechazado algún registro; queda anotado en este equipo.';
    if (r.parado?.que === 'entrar') sinAcceso(r.parado.mensaje);
    else if (r.parado?.que === 'aviso') { parar(); if (config.servidor) config.servidor.aviso_aceptado = false; }
    else if (r.parado) estado.mensaje = `${r.parado.mensaje} Se guarda aquí y se reintenta.`;
  } finally {
    subiendo = false;
    pintar();
  }
}

async function refrescar() {
  if (!estado.conSesion) return;
  try {
    await leerServidor();
    estado.mensaje = null;
  } catch (err) {
    if (err.que === 'entrar') sinAcceso(err.message);
    else estado.mensaje = `${err.message} Se sigue con lo último que se leyó.`;
  }
  await subir();
}

async function iniciar({ tareaId }) {
  const s = config.servidor;
  if (!estado.conSesion || !s?.aviso_aceptado || motor.grabando || ocupado) return;
  ocupado = true;
  try {
    estado.mensaje = null;
    if (s.capturas !== 'sin') await abrirPantalla();
    motor.iniciar({ tareaId: tareaId || null });
    config.tarea = tareaId || null;
    guardarConfig();
  } catch {
    cerrarPantalla();
    estado.mensaje = 'No se puede grabar la pantalla. Da el permiso y vuelve a iniciar.';
  } finally {
    ocupado = false;
    pintar();
  }
}

function parar() {
  motor?.parar();
  cerrarPantalla();
  subir();
  pintar();
}

/** Lo que pide la pantalla. Los errores vuelven como mensaje. */
function atender(canal, fn) {
  ipcMain.handle(canal, async (_e, datos) => {
    try {
      await fn(datos || {});
    } catch (err) {
      estado.mensaje = err.message;
    }
    pintar();
    return estado;
  });
}

atender('estado', async () => {});
atender('entrar', async ({ crm, email, password }) => {
  const nueva = new Api({ url: urlDelCrm(crm) });
  const r = await nueva.entrar(email, password, os.hostname());
  config = { crm, email: String(email).trim().toLowerCase(), clave: r.token };
  nueva.clave = r.token;
  api = nueva;
  abrirCuenta();
  estado.conSesion = true;
  guardarConfig();
  await refrescar();
});
atender('salir', async () => {
  parar();
  await subir();
  await api?.salir().catch(() => {});
  config = {};
  estado.conSesion = false;
  estado.mensaje = null;
  guardarConfig();
});
atender('aceptar', async () => {
  await api.aceptar(config.servidor.aviso_version);
  await refrescar();
});
atender('crear-tarea', async ({ nombre, projectId }) => {
  await api.crearTarea(nombre, projectId);
  await refrescar();
});
atender('iniciar', iniciar);
atender('parar', async () => parar());

app.whenReady().then(async () => {
  config = leerConfig();
  const inactividad = await crearInactividad({ powerMonitor });
  quieto = inactividad;
  estado.inactividadFiable = inactividad.fiable;

  session.defaultSession.setDisplayMediaRequestHandler((_peticion, responder) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((fuentes) => {
      const principal = String(screen.getPrimaryDisplay().id);
      const video = fuentes.find((f) => f.display_id === principal) || fuentes[0];
      responder(video ? { video } : {});
    }).catch(() => responder({}));
  });

  ventana = new BrowserWindow({ width: 440, height: 640, title: 'Contador de horas', autoHideMenuBar: true, webPreferences: { preload: PRELOAD } });
  // Cerrar la ventana no para nada: queda en la bandeja y el rótulo sigue.
  ventana.on('close', (e) => { if (!app.saliendo) { e.preventDefault(); ventana.hide(); } });
  ventana.on('page-title-updated', (e) => e.preventDefault());
  bandeja = new Tray(punto([120, 120, 120]));
  bandeja.on('click', () => ventana.show());
  await ventana.loadFile(path.join(AQUI, 'ui', 'index.html'));

  if (config.clave) {
    api = new Api({ url: urlDelCrm(config.crm), clave: config.clave });
    abrirCuenta();
    estado.conSesion = true;
  }
  pintar();
  refrescar();

  setInterval(async () => {
    if (!motor?.grabando) return;
    await motor.latido();
    pintar();
  }, 1000);
  setInterval(refrescar, 5 * 60_000);
  setInterval(subir, 60_000);
  for (const suceso of ['suspend', 'lock-screen', 'shutdown']) powerMonitor.on(suceso, () => { if (motor?.grabando) parar(); });
});

app.on('second-instance', () => ventana?.show());
app.on('before-quit', () => { app.saliendo = true; motor?.parar(); cerrarPantalla(); });
app.on('window-all-closed', () => {});
