import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { UPLOAD_DIR } from './config.js';

sharp.cache({ files: 0 });

/** Сжимает загруженное фото в WebP: основное (до 1600px) + превью (до 520px). Возвращает имена файлов. */
export async function processPhoto(buffer) {
  const id = crypto.randomBytes(10).toString('hex');
  const file = `${id}.webp`, thumb = `${id}_t.webp`;
  const img = sharp(buffer, { failOn: 'error' }).rotate(); // учитываем EXIF-ориентацию
  await Promise.all([
    img.clone().resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(UPLOAD_DIR, file)),
    img.clone().resize({ width: 520, height: 390, fit: 'cover' }).webp({ quality: 70 }).toFile(path.join(UPLOAD_DIR, thumb)),
  ]);
  return { file, thumb };
}

export async function processAvatar(buffer) {
  const file = `av_${crypto.randomBytes(8).toString('hex')}.webp`;
  await sharp(buffer).rotate().resize(256, 256, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(UPLOAD_DIR, file));
  return file;
}

export const removeFiles = (...names) =>
  Promise.all(names.filter((n) => n && !n.startsWith('seed_')).map((n) => fs.unlink(path.join(UPLOAD_DIR, n)).catch(() => {})));
