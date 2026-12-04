import { Injectable } from '@nestjs/common';
import { S3StorageService as S3Storage } from '@safekeep/engine/s3-storage.js';
export { s3Error } from '@safekeep/engine/s3-storage.js';

@Injectable()
export class S3StorageService extends S3Storage {}
