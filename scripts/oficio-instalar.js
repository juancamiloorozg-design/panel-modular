import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newBusiness, validateBusiness } from '../public/model.js';
import { prepareAccount } from '../src/auth.js';
import { openDatabase } from '../src/db.js';

try {
  const [name, user, template = 'tienda', ...extra] = process.argv.slice(2);
  const target = process.env.PANEL_DB;
  if (!name || !user || extra.length || !target || !isAbsolute(target)) {
    throw new Error('Define PANEL_DB con una ruta absoluta y ejecuta npm run oficio:instalar -- "Nombre del negocio" usuario [plantilla].');
  }
  const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
  const file = resolve(target);
  const pathForCheck = path => process.platform === 'win32' ? path.toLowerCase() : path;
  if (pathForCheck(file + sep).startsWith(pathForCheck(publicDir))) {
    throw new Error('Guarda la base SQLite en una carpeta privada, fuera de public/.');
  }
  const business = newBusiness(randomUUID(), name.trim(), template);
  if (!business || !validateBusiness(business, business.id)) throw new Error('Revisa el nombre y la plantilla del negocio.');
  const account = await prepareAccount(user.trim(), process.env.PANEL_ADMIN_PASSWORD, 'admin');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  try {
    closeSync(openSync(file, 'wx', 0o600));
  } catch (problem) {
    if (problem.code === 'EEXIST') throw new Error('La ruta ya contiene un archivo. Usa una ruta nueva para evitar sobrescribir datos.');
    throw problem;
  }
  const database = openDatabase(file, { seedExamples: false });
  try { database.installBusiness(business, account); }
  finally { database.close(); }
  console.log('Instalación preparada: ' + business.name + ' · Cuenta: ' + account.user);
} catch (problem) {
  console.error(problem.message);
  process.exitCode = 1;
}
