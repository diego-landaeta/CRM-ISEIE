const $ = (id) => document.getElementById(id);
const escrito = (s) => `${Math.floor(s / 3600)} h ${String(Math.floor(s / 60) % 60).padStart(2, '0')} min`;
const reloj = (s) => [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
let listas = '';

function opciones(select, filas, vacia, elegida) {
  select.replaceChildren(new Option(vacia, ''), ...filas.map((f) => new Option(f.nombre, f.id)));
  if (elegida && filas.some((f) => String(f.id) === String(elegida))) select.value = String(elegida);
}

function pintar(e) {
  const s = e.servidor;
  $('grabando').hidden = !e.grabando;
  $('mensaje').hidden = !e.mensaje;
  $('mensaje').textContent = e.mensaje || '';
  $('acceso').hidden = e.conSesion;
  $('salir').hidden = !e.conSesion;
  $('aviso').hidden = !(e.conSesion && s && !s.aviso_aceptado);
  $('principal').hidden = !(e.conSesion && s?.aviso_aceptado);
  if (!$('crm').options.length) $('crm').replaceChildren(...e.crms.map((c) => new Option(c.nombre, c.id)));
  if (!$('texto-aviso').children.length) {
    $('texto-aviso').replaceChildren(...e.aviso.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  }
  // Las listas solo se rehacen si cambian: si no, se cerrarían al elegir.
  const nuevas = JSON.stringify([s?.tareas, s?.proyectos]);
  if (s && nuevas !== listas) {
    listas = nuevas;
    opciones($('tarea'), s.tareas, 'Sin tarea', $('tarea').value);
    opciones($('proyecto'), s.proyectos, 'Sin proyecto');
  }
  $('tarea').disabled = e.grabando;
  $('tiempo').textContent = reloj(e.segundos);
  $('iniciar').hidden = e.grabando;
  $('parar').hidden = !e.grabando;
  $('hoy').textContent = `Hoy, ya en el CRM: ${escrito(e.hoy)}`;
  $('pendientes').textContent = e.pendientes ? `Pendiente de subir: ${e.pendientes}` : 'Todo subido';
  $('inactividad').hidden = e.inactividadFiable;
}

$('acceso').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  pintar(await window.contador.entrar({ crm: $('crm').value, email: $('email').value, password: $('password').value }));
  $('password').value = '';
});
$('aceptar').addEventListener('click', async () => pintar(await window.contador.aceptar()));
$('iniciar').addEventListener('click', async () => pintar(await window.contador.iniciar({ tareaId: Number($('tarea').value) || null })));
$('parar').addEventListener('click', async () => pintar(await window.contador.parar()));
$('salir').addEventListener('click', async () => pintar(await window.contador.salir()));
$('nueva').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nombre = $('nombre').value.trim();
  if (!nombre) return;
  pintar(await window.contador.crearTarea({ nombre, projectId: Number($('proyecto').value) || null }));
  $('nombre').value = '';
});
window.contador.alCambiar(pintar);
window.contador.estado().then(pintar);
