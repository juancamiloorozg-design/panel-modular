import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db.js';

const script = fileURLToPath(new URL('../scripts/oficio-db.js', import.meta.url));

function run(database, ...args) {
  return spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, PANEL_DB: database }, encoding: 'utf8',
  });
}

test('previsualiza cambios, valida la suscripción y exige la versión actual para aplicarla', () => {
  const folder = mkdtempSync(join(tmpdir(), 'oficio-suscripciones-cli-'));
  const database = join(folder, 'panel.sqlite');
  try {
    const db = openDatabase(database);
    db.close();

    const preview = run(database, 'actualizar', 'mercado', '--plan', 'pro', '--estado', 'suspended', '--vence', '2028-02-29');
    assert.equal(preview.status, 0, preview.stderr);
    const proposal = JSON.parse(preview.stdout);
    assert.equal(proposal.aplicado, false);
    assert.equal(proposal.antes.version, 1);
    assert.equal(proposal.despues.expires_at, '2028-02-29T00:00:00.000Z');
    assert.equal(JSON.parse(run(database, 'ver', 'mercado').stdout).plan, 'demo');

    for (const [field, value] of [['plan', 'enterprise'], ['estado', 'borrado'], ['vence', '2027-02-29']]) {
      const invalid = run(database, 'actualizar', 'mercado', '--' + field, value, '--aplicar', '--version', '1');
      assert.equal(invalid.status, 1);
    }
    const missingVersion = run(database, 'actualizar', 'mercado', '--plan', 'pro', '--aplicar');
    assert.equal(missingVersion.status, 1);

    const applied = run(database, 'actualizar', 'mercado', '--plan', 'pro', '--estado', 'suspended', '--vence', '2028-02-29', '--aplicar', '--version', '1');
    assert.equal(applied.status, 0, applied.stderr);
    const saved = JSON.parse(applied.stdout);
    assert.equal(saved.aplicado, true);
    assert.equal(saved.despues.version, 2);
    assert.equal(saved.despues.status, 'suspended');

    const stale = run(database, 'actualizar', 'mercado', '--plan', 'basic', '--aplicar', '--version', '1');
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /La versión cambió/);
    const cleared = run(database, 'actualizar', 'mercado', '--vence', 'sin-vencimiento', '--aplicar', '--version', '2');
    assert.equal(cleared.status, 0, cleared.stderr);
    assert.equal(JSON.parse(cleared.stdout).despues.expires_at, null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('crea un respaldo íntegro con la base abierta y protege los archivos existentes', () => {
  const folder = mkdtempSync(join(tmpdir(), 'oficio-respaldos-cli-'));
  const database = join(folder, 'panel.sqlite');
  const output = join(folder, 'respaldo.sqlite');
  let source;
  let copy;
  try {
    assert.equal(run(database, 'listar').status, 1);
    assert.equal(existsSync(database), false);
    source = openDatabase(database);

    const result = run(database, 'respaldar', output);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).integridad, 'ok');
    if (process.platform !== 'win32') assert.equal(statSync(output).mode & 0o777, 0o600);
    copy = new DatabaseSync(output, { readOnly: true });
    assert.equal(copy.prepare('SELECT COUNT(*) AS total FROM businesses').get().total, 2);

    const repeated = run(database, 'respaldar', output);
    assert.equal(repeated.status, 1);
    assert.match(repeated.stderr, /ya existe/);
    assert.equal(copy.prepare('PRAGMA quick_check(1)').get().quick_check, 'ok');
  } finally {
    copy?.close();
    source?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
