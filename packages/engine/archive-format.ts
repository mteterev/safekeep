export const archiveFormats = {
  postgres: { file: 'backup.dump', format: 'postgres-custom' },
  mysql: { file: 'backup.sql.gz', format: 'mysql-sql-gzip' },
  mariadb: { file: 'backup.sql.gz', format: 'mariadb-sql-gzip' },
  mongodb: { file: 'backup.archive.gz', format: 'mongodb-archive-gzip' },
  qdrant: { file: 'backup.snapshot', format: 'qdrant-collection-snapshot' },
  chroma: { file: 'backup.jsonl.gz', format: 'chroma-collection-jsonl-gzip' },
  custom: { file: 'backup.bin', format: 'docker-exec-stdout' },
  s3: { file: 'backup.tar', format: 's3-objects-tar' },
} as const;

export type Engine = keyof typeof archiveFormats;
export type ArchiveFile = (typeof archiveFormats)[Engine]['file'];
export type Archive = { file: ArchiveFile; bytes: number; sha256: string };
export const archiveFiles = [...new Set(Object.values(archiveFormats).map(({ file }) => file))];
export const isArchiveFile = (value: unknown): value is ArchiveFile => archiveFiles.some((file) => file === value);
