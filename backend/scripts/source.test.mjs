import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSource } from '../dist/modules/backups/sources.js';
import { parseDirectSource } from '../dist/modules/direct-backup/source.js';
import { parseProfile } from '@safekeep/engine/s3-profile.js';

const postgres = {
  engine: 'postgres', mode: 'direct', host: 'DB.Example.org', port: 5432,
  database: 'app', ssl: 'require', user: 'fixture', password: 'fixture-password',
};

test('a saved direct PostgreSQL source keeps its connection fields', () => {
  const saved = parseSource(postgres);
  const { mode, ...settings } = saved;
  assert.equal(mode, 'direct');
  assert.deepEqual(parseDirectSource(JSON.parse(JSON.stringify(saved))), settings);
});

test('dot segments in database names are rejected', () => {
  for (const parse of [parseSource, parseDirectSource]) {
    assert.throws(() => parse({ ...postgres, database: '..' }));
  }
});

test('S3 source preserves its exact prefix in the persisted job', () => {
  const { mode, ...saved } = parseSource({ engine: 's3', mode: 'direct', profile: {
    endpoint: 'https://storage.example.org', bucket: 'fixture', region: 'us-east-1', prefix: 'uploads/',
    accessKey: 'fixture', secretKey: 'fixture-secret', pathStyle: true,
  } });
  assert.deepEqual(parseDirectSource(saved), saved);
});

test('container sources survive serialization and do not become direct sources', () => {
  const { host: _host, ...fields } = postgres;
  const saved = parseSource({ ...fields, mode: 'node-network', container: 'postgres-fixture' });
  assert.deepEqual(parseSource(JSON.parse(JSON.stringify(saved))), saved);
  assert.throws(() => parseDirectSource(saved));
});

test('S3 destinations reject dot segments in their managed prefix', () => {
  assert.throws(() => parseProfile({
    endpoint: 'https://storage.example.org', bucket: 'fixture', region: 'us-east-1', prefix: 'uploads/../backup',
    accessKey: 'fixture', secretKey: 'fixture-secret', pathStyle: true,
  }), /invalid_s3_profile/);
});
