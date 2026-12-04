import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSource } from './parse-source.ts';

const profile = {
  endpoint: 'https://s3.example.org', region: 'us-east-1', bucket: 'archives', prefix: 'uploads/',
  pathStyle: true, accessKey: 'key', secretKey: 'secret',
};

describe('источник бэкапа', () => {
  it('принимает прямое подключение Postgres', () => {
    const source = parseSource({ mode: 'direct', engine: 'postgres', host: 'DB.Example.ORG', port: 5432, ssl: 'disable', database: 'app', user: 'keeper', password: 'secret' });
    assert.equal(source.engine, 'postgres');
    assert.equal('host' in source && source.host, 'db.example.org');
  });

  it('отклоняет адрес с протоколом', () => {
    assert.throws(() => parseSource({ mode: 'direct', engine: 'postgres', host: 'http://db.example.org', port: 5432, ssl: 'disable', database: 'app', user: 'keeper', password: 'secret' }), /домен или IP/);
  });

  it('принимает свою команду в Docker и отклоняет штатный дамп', () => {
    const source = parseSource({ mode: 'docker-exec', engine: 'custom', container: 'db-1', command: 'pg_dump' });
    assert.equal(source.engine, 'custom');
    assert.throws(() => parseSource({ mode: 'docker-exec', engine: 'postgres', container: 'db-1' }), /Docker Exec/);
  });

  it('принимает источник S3 и не пускает его через Docker Exec', () => {
    const source = parseSource({ mode: 'direct', engine: 's3', profile });
    assert.equal(source.engine, 's3');
    assert.equal(source.profile.prefix, 'uploads/');
    assert.throws(() => parseSource({ mode: 'docker-exec', engine: 's3', profile }), /источника S3/);
  });
});
