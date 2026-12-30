import { dossierDeLaWeb } from '../dossiers/dossier-web.js';
import * as ProductModel from './product.model.js';
import { AppError } from '../../shared/utils/AppError.js';
import { saveLocal, deleteLocal } from '../../shared/services/localStorage.service.js';
import { logger } from '../../shared/utils/logger.js';
import crypto from 'crypto';
import { query } from '../../shared/config/db.js';

export async function listByProject(projectId, opts = {}) {
  return ProductModel.findByProject(projectId, opts);
}

export async function getById(id, projectId) {
  const product = await ProductModel.findById(id);
  if (!product) throw new AppError('Producto no encontrado', 404, 'PRODUCT_NOT_FOUND');
  if (product.project_id !== projectId) throw new AppError('No tienes acceso a este producto', 403, 'FORBIDDEN');
  // Sin PDF subido, la ficha enseña el dossier que genera la web.
  product.dossier_web_url = dossierDeLaWeb(product.url_info);
  return product;
}

/**
 * #770 · El responsable de desarrollar un curso: un tutor o un tutor redactor de
 * alta. Lo comprueba el servidor: el desplegable solo propone, y sin esto se
 * podría fijar a cualquiera (y la venta acabaría asignándole el pendiente).
 */
async function comprobarResponsable(data) {
  if (!data.responsable_desarrollo_id) return;
  const { rows } = await query(
    `SELECT 1 FROM users WHERE id = $1 AND role IN ('tutor', 'tutor_redactor') AND active`, [data.responsable_desarrollo_id]);
  if (!rows.length) throw new AppError('El responsable tiene que ser un tutor o un tutor redactor activo', 400, 'VALIDATION_ERROR');
}

export async function create(data) {
  const existing = await ProductModel.findByProjectAndName(data.projectId, data.nombre);
  if (existing) throw new AppError('Ya existe un producto con ese nombre en este proyecto', 409, 'PRODUCT_DUPLICATE');
  await comprobarResponsable(data);
  return ProductModel.create(data);
}

export async function update(id, projectId, data) {
  const product = await getById(id, projectId);
  if (data.nombre && data.nombre !== product.nombre) {
    const existing = await ProductModel.findByProjectAndName(projectId, data.nombre);
    if (existing) throw new AppError('Ya existe un producto con ese nombre en este proyecto', 409, 'PRODUCT_DUPLICATE');
  }
  await comprobarResponsable(data);
  return ProductModel.update(id, data);
}

export async function deactivate(id, projectId) {
  await getById(id, projectId);
  return ProductModel.deactivate(id);
}

function extOf(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/svg+xml') return 'svg';
  return 'bin';
}

export async function uploadImage(id, projectId, file) {
  const product = await getById(id, projectId);
  if (!file) throw new AppError('Archivo requerido', 400, 'FILE_REQUIRED');

  if (product.image_key) {
    deleteLocal(product.image_key).catch(err =>
      logger.warn({ err, key: product.image_key }, 'No se pudo borrar imagen previa')
    );
  }

  const ext = extOf(file.mimetype);
  const key = `products/${projectId}/${id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  await saveLocal(key, file.buffer);

  const stored = `/api/products/${id}/image?v=${Date.now()}`;
  return ProductModel.update(id, { image_url: stored, image_key: key });
}

export async function removeImage(id, projectId) {
  const product = await getById(id, projectId);
  if (product.image_key) {
    deleteLocal(product.image_key).catch(err =>
      logger.warn({ err, key: product.image_key }, 'No se pudo borrar imagen')
    );
  }
  return ProductModel.update(id, { image_url: null, image_key: null });
}

// El image_url ya viene resuelto en el upload — devolverlo tal cual.
// Cuando se añada R2, este helper hace presigned URL si key.startsWith('r2://').
export async function resolveImageUrl(imageUrl) {
  return imageUrl || null;
}
