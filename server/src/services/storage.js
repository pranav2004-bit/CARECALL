import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { badRequest, notFound } from '../middleware/errors.js';

/**
 * Uploaded files (medical documents, lab reports, prescriptions).
 * FILE_STORAGE=database (default) keeps the bytes in PostgreSQL, so free hosts that wipe
 * their disk on every restart (Render, Railway…) lose nothing. FILE_STORAGE=disk writes
 * them to UPLOAD_DIR. Files saved on disk earlier stay readable either way.
 */
const EXT = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

if (config.fileStorage === 'disk') fs.mkdirSync(config.uploadDir, { recursive: true });

/** Multer middleware that keeps the upload in memory (10 MB max) and checks its type. */
export function uploader(types, message) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 },
    fileFilter: (req, file, cb) => (types.includes(file.mimetype) ? cb(null, true) : cb(badRequest(message))),
  });
}

/** Persists an uploaded file. Returns the columns to store on the documents row. */
export async function storeUpload(file) {
  const storedName = `${crypto.randomUUID()}${EXT.get(file.mimetype) ?? ''}`;
  if (config.fileStorage === 'database') return { storedName, content: file.buffer };
  await fs.promises.writeFile(path.join(config.uploadDir, storedName), file.buffer);
  return { storedName, content: null };
}

/** Undo storeUpload when the database insert fails. */
export function discardUpload(stored) {
  if (stored && !stored.content) fs.rm(path.join(config.uploadDir, stored.storedName), { force: true }, () => {});
}

/** Removes the disk copy of a deleted document (database copies go with the row). */
export function deleteStoredFile(doc) {
  if (!doc.content) fs.rm(path.join(config.uploadDir, path.basename(doc.stored_name)), { force: true }, () => {});
}

/** Streams a document row (selected with its content column) to the response. */
export function sendStoredFile(res, doc, { download = false } = {}) {
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`);
  if (doc.content) return res.end(Buffer.from(doc.content));
  const filePath = path.join(config.uploadDir, path.basename(doc.stored_name));
  if (!fs.existsSync(filePath)) throw notFound('File is missing from storage');
  fs.createReadStream(filePath).pipe(res);
}
