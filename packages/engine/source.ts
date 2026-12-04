import { isIP } from 'node:net';

export type Address = { host: string; port: number; ssl: 'disable' | 'require'; sshConnectionId?: string };
export type SqlSource = Address & { engine: 'postgres' | 'mysql' | 'mariadb'; database: string; user: string; password: string };
export type MongoSource = Address & { engine: 'mongodb'; database: string; user: string; password: string; authDatabase: string };
export type QdrantSource = Address & { engine: 'qdrant'; collection: string; apiKey: string };
export type ChromaSource = Address & { engine: 'chroma'; tenant: string; database: string; collection: string; apiKey: string };
export type DatabaseSource = SqlSource | MongoSource | QdrantSource | ChromaSource;
export const authority = (host: string) => isIP(host) === 6 ? `[${host}]` : host;
