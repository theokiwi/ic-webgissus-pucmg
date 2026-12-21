import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import { ADMIN_URL, TEST_DATABASE_URL, TEST_DB } from './banco.js';

/** Recria webgissus_test, aplica os esquemas (ETL, acessos, sentimentos, caminhabilidade) e os seeds sintéticos. */
export default async function setup() {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  const cliente = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await cliente.connect();
  try {
    const schema = await readFile(resolve(import.meta.dirname, '../../../infra/db/001_schema.sql'), 'utf8');
    const acessos = await readFile(resolve(import.meta.dirname, '../../../infra/db/002_acessos.sql'), 'utf8');
    const sentimentos = await readFile(resolve(import.meta.dirname, '../../../infra/db/003_sentimentos.sql'), 'utf8');
    const caminhabilidade = await readFile(resolve(import.meta.dirname, '../../../infra/db/004_caminhabilidade.sql'), 'utf8');
    const seed = await readFile(resolve(import.meta.dirname, 'fixtures/seed.sql'), 'utf8');
    const seedSentimentos = await readFile(resolve(import.meta.dirname, 'fixtures/sentimentos.sql'), 'utf8');
    const seedCaminhabilidade = await readFile(resolve(import.meta.dirname, 'fixtures/caminhabilidade.sql'), 'utf8');
    await cliente.query(schema);
    await cliente.query(acessos);
    await cliente.query(sentimentos);
    await cliente.query(caminhabilidade);
    await cliente.query(seed);
    await cliente.query(seedSentimentos);
    await cliente.query(seedCaminhabilidade);
  } finally {
    await cliente.end();
  }
}
