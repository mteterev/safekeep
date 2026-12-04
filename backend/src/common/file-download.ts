import { sendArchiveFile } from '@safekeep/engine/file-download.js';
import type { Request, Response } from 'express';

export function sendFile(path: string, filename: string, request: Request, response: Response, resumable = true) {
  return sendArchiveFile(path, filename, request, response, resumable);
}
