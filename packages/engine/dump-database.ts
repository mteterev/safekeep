import { dumpChroma } from './engines/chroma.ts';
import { dumpMongo } from './engines/mongodb.ts';
import { dumpMySql } from './engines/mysql.ts';
import { dumpPostgres } from './engines/postgres.ts';
import { dumpQdrant } from './engines/qdrant.ts';
import type { DatabaseSource } from './source.ts';

export async function dumpDatabase(source: DatabaseSource, staging: string, destination: string) {
  switch (source.engine) {
    case 'postgres': return { details: { database: source.database, ...await dumpPostgres(source, staging, destination) } };
    case 'mysql':
    case 'mariadb': return { details: { database: source.database, ...await dumpMySql(source, staging, destination) } };
    case 'mongodb': return { details: { database: source.database, ...await dumpMongo(source, staging, destination) } };
    case 'qdrant': return dumpQdrant(source, staging, destination);
    case 'chroma': return { details: await dumpChroma(source, staging, destination) };
  }
}
