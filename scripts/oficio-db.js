import { closeSync, linkSync, mkdtempSync, openSync, realpathSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

const plans = ['demo', 'basic', 'pro'];
const statuses = ['active', 'suspended'];
const businessFields = "id, json_extract(data, '$.name') AS name, plan, status, expires_at, version";
const help = `Uso con PANEL_DB definido como una ruta absoluta a SQLite:
  npm run oficio:db -- listar
  npm run oficio:db -- ver <id>
  npm run oficio:db -- actualizar <id> [--plan demo|basic|pro] [--estado active|suspended] [--vence AAAA-MM-DD|AAAA-MM-DDTHH:MM:SSZ|sin-vencimiento]
  npm run oficio:db -- actualizar <id> <opciones> --aplicar --version <versión-actual>
  npm run oficio:db -- respaldar <archivo-nuevo>

La fecha sin hora vence a las 00:00 UTC de ese día. Sin --aplicar, actualizar solo muestra una vista previa.`;

function expiration(value) {
  if (value === 'sin-vencimiento') return null;
  const input = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00Z' : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input)) {
    throw new Error('Usa una fecha AAAA-MM-DD, una fecha y hora UTC terminada en Z o sin-vencimiento.');
  }
  const iso = input.includes('.') ? input : input.replace(/Z$/, '.000Z');
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso) throw new Error('La fecha de vencimiento no es válida.');
  return iso;
}

function openExistingDatabase(writable) {
  const filename = process.env.PANEL_DB;
  if (!filename || !isAbsolute(filename)) throw new Error('Define PANEL_DB con la ruta absoluta a una base de datos existente.');
  const path = realpathSync(filename);
  if (!statSync(path).isFile()) throw new Error('PANEL_DB debe apuntar a un archivo.');
  const db = new DatabaseSync(path, { readOnly: !writable });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const columns = new Set(db.prepare('PRAGMA table_info(businesses)').all().map(column => column.name));
    if (!['id', 'data', 'version', 'plan', 'status', 'expires_at'].every(column => columns.has(column))) {
      throw new Error('Esta base de datos no tiene el esquema de suscripciones de Oficio. Ejecuta primero la migración del servidor.');
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function findBusiness(db, id) {
  const business = db.prepare('SELECT ' + businessFields + ' FROM businesses WHERE id = ?').get(id);
  if (!business) throw new Error('Negocio no encontrado. Usa listar para confirmar su ID.');
  return business;
}

function changeSubscription(db, id, changes, expectedVersion) {
  if (expectedVersion === undefined) {
    const before = findBusiness(db, id);
    return { aplicado: false, antes: before, despues: { ...before, ...changes } };
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const before = findBusiness(db, id);
    if (before.version !== expectedVersion) throw new Error('La versión cambió. Revisa los datos con ver y vuelve a ejecutar la actualización.');
    const next = { ...before, ...changes };
    const changed = ['plan', 'status', 'expires_at'].some(key => before[key] !== next[key]);
    if (changed) {
      db.prepare('UPDATE businesses SET plan = ?, status = ?, expires_at = ?, version = version + 1 WHERE id = ?')
        .run(next.plan, next.status, next.expires_at, id);
    }
    const after = changed ? findBusiness(db, id) : before;
    db.exec('COMMIT');
    return { aplicado: changed, antes: before, despues: after };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

async function backupDatabase(db, output) {
  const target = resolve(output);
  const directory = mkdtempSync(join(dirname(target), '.oficio-respaldo-'));
  const snapshot = join(directory, 'snapshot.sqlite');
  try {
    closeSync(openSync(snapshot, 'wx', 0o600));
    await backup(db, snapshot);
    const copy = new DatabaseSync(snapshot, { readOnly: true });
    try {
      if (copy.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') throw new Error('El respaldo no superó la comprobación de integridad.');
    } finally {
      copy.close();
    }
    try { linkSync(snapshot, target); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('El archivo de respaldo ya existe. Elige otro nombre.');
      throw error;
    }
    return { respaldo: target, integridad: 'ok' };
  } finally {
    for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(snapshot + suffix, { force: true });
    rmdirSync(directory);
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      plan: { type: 'string' }, estado: { type: 'string' }, vence: { type: 'string' },
      aplicar: { type: 'boolean' }, version: { type: 'string' }, ayuda: { type: 'boolean', short: 'h' },
    },
  });
  if (values.ayuda || positionals.length === 0) return console.log(help);
  const [command, target] = positionals;
  const count = { listar: 1, ver: 2, actualizar: 2, respaldar: 2 };
  if (!Object.hasOwn(count, command) || positionals.length !== count[command]) throw new Error(help);
  if (command !== 'actualizar' && Object.keys(values).length) throw new Error('Las opciones de edición solo se usan con actualizar.');

  const changes = {};
  let expectedVersion;
  if (command === 'actualizar') {
    if (values.plan !== undefined) {
      if (!plans.includes(values.plan)) throw new Error('El plan debe ser demo, basic o pro.');
      changes.plan = values.plan;
    }
    if (values.estado !== undefined) {
      if (!statuses.includes(values.estado)) throw new Error('El estado debe ser active o suspended.');
      changes.status = values.estado;
    }
    if (values.vence !== undefined) changes.expires_at = expiration(values.vence);
    if (!Object.keys(changes).length) throw new Error('Indica al menos un cambio de plan, estado o vencimiento.');
    if (values.aplicar) {
      expectedVersion = Number(values.version);
      if (!/^\d+$/.test(values.version ?? '') || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        throw new Error('Para aplicar, indica --version con el número que mostró la vista previa.');
      }
    } else if (values.version !== undefined) throw new Error('Usa --version junto con --aplicar.');
  }

  const db = openExistingDatabase(expectedVersion !== undefined);
  try {
    const result = command === 'listar' ? db.prepare('SELECT ' + businessFields + ' FROM businesses ORDER BY name, id').all() :
      command === 'ver' ? findBusiness(db, target) : command === 'respaldar' ? await backupDatabase(db, target) :
      changeSubscription(db, target, changes, expectedVersion);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
