const { contextBridge, ipcRenderer } = require('electron');

// Lo único que las pantallas pueden pedirle al programa.
const pedir = (canal) => (datos) => ipcRenderer.invoke(canal, datos);
contextBridge.exposeInMainWorld('contador', {
  estado: pedir('estado'),
  entrar: pedir('entrar'),
  salir: pedir('salir'),
  aceptar: pedir('aceptar'),
  crearTarea: pedir('crear-tarea'),
  iniciar: pedir('iniciar'),
  parar: pedir('parar'),
  alCambiar: (fn) => ipcRenderer.on('estado', (_e, estado) => fn(estado)),
});
