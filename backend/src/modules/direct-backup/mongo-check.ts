import { MongoClient } from 'mongodb';
import { authority, type MongoSource } from '@safekeep/engine/source.js';
const mongoUri = (source: MongoSource) => `mongodb://${authority(source.host)}:${source.port}/`;

export async function checkMongo(source: MongoSource) {
  const client = new MongoClient(mongoUri(source), {
    directConnection: true, tls: source.ssl === 'require', serverSelectionTimeoutMS: 10_000, connectTimeoutMS: 10_000,
    ...(source.user ? { auth: { username: source.user, password: source.password }, authSource: source.authDatabase } : {}),
  });
  try { await client.db(source.database).command({ ping: 1 }, { timeoutMS: 15_000 }); }
  finally { await client.close(); }
}

