import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../../shared/utils/AppError.js';
import { firmaDelInstalador, firmaDelInstaladorValida } from '../whatsapp-app/instalador.firma.js';

/**
 * El programa del contador de horas, para bajarlo desde «Horas» (#1329). Los
 * archivos se suben al servidor junto al CRM, en `descargas/`; no van en el repo.
 */
const ARCHIVOS = { windows: 'Contador-de-horas-Setup.exe', linux: 'Contador-de-horas.AppImage' };
const DE_SERIE = fileURLToPath(new URL('../../../descargas/', import.meta.url));

const rutaDe = (sistema) => path.join(process.env.HORAS_INSTALADORES || DE_SERIE, ARCHIVOS[sistema]);
const firmado = (sistema) => `horas-${sistema}`;

/** Los que hay subidos, con lo que pesan y su firma de 15 minutos. */
export function instaladores() {
  return Object.keys(ARCHIVOS).filter((s) => fs.existsSync(rutaDe(s))).map((sistema) => ({
    sistema, mb: Math.round(fs.statSync(rutaDe(sistema)).size / 1e6), firma: firmaDelInstalador(Date.now(), firmado(sistema)),
  }));
}

/** Lo baja el navegador, que no manda la sesión: el permiso es la firma de la dirección. */
export function bajarInstalador(req, res, next) {
  const { sistema } = req.params;
  if (!Object.hasOwn(ARCHIVOS, sistema)) return next(new AppError('No encontrado', 404, 'NOT_FOUND'));
  if (!firmaDelInstaladorValida(req.query, Date.now(), firmado(sistema))) {
    return next(new AppError('El enlace ha caducado. Vuelve a pulsar el botón de descargar.', 403, 'ENLACE_CADUCADO'));
  }
  if (!fs.existsSync(rutaDe(sistema))) {
    return next(new AppError('El programa aún no está en el servidor. Avisa a soporte.', 404, 'SIN_INSTALADOR'));
  }
  return res.download(rutaDe(sistema), ARCHIVOS[sistema]);
}
