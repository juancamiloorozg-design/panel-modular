import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seed } from '../public/model.js';

const subscriptionState = `CASE
  WHEN status = 'suspended' THEN 'suspended'
  WHEN expires_at IS NOT NULL AND COALESCE(julianday(expires_at) > julianday('now'), 0) = 0 THEN 'expired'
  ELSE 'active'
END`;

function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (problem) {
    db.exec('ROLLBACK');
    throw problem;
  }
}

export function openDatabase(database, { seedExamples = true } = {}) {
  if (database !== ':memory:') mkdirSync(dirname(resolve(database)), { recursive: true });
  const db = new DatabaseSync(database, { enableForeignKeyConstraints: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    transaction(db, () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS businesses (
          id TEXT PRIMARY KEY,
          data TEXT NOT NULL,
          version INTEGER NOT NULL,
          plan TEXT NOT NULL DEFAULT 'demo' CHECK (plan IN ('demo', 'basic', 'pro')),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
          expires_at TEXT
        );
        CREATE TABLE IF NOT EXISTS business_owners (business_id TEXT PRIMARY KEY, username TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS users (
          user TEXT PRIMARY KEY,
          salt BLOB NOT NULL,
          hash BLOB NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'reader'))
        );
        CREATE TABLE IF NOT EXISTS business_members (
          user TEXT NOT NULL REFERENCES users(user),
          business_id TEXT NOT NULL REFERENCES businesses(id),
          role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'reader')),
          PRIMARY KEY (user, business_id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS website_key ON businesses(json_extract(data, '$.website.key'));
      `);
      const columns = new Set(db.prepare('PRAGMA table_info(businesses)').all().map(column => column.name));
      if (!columns.has('plan')) db.exec("ALTER TABLE businesses ADD COLUMN plan TEXT NOT NULL DEFAULT 'demo' CHECK (plan IN ('demo', 'basic', 'pro'))");
      if (!columns.has('status')) db.exec("ALTER TABLE businesses ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'))");
      if (!columns.has('expires_at')) db.exec('ALTER TABLE businesses ADD COLUMN expires_at TEXT');

      if (seedExamples && !db.prepare('SELECT EXISTS(SELECT 1 FROM users) AS present').get().present) {
        const insertExample = db.prepare('INSERT OR IGNORE INTO businesses (id, data, version) VALUES (?, ?, 1)');
        for (const business of seed) insertExample.run(business.id, JSON.stringify(business));
      }
    });

    const countUsers = db.prepare('SELECT EXISTS(SELECT 1 FROM users) AS present');
    const findUser = db.prepare('SELECT user, salt, hash, role FROM users WHERE user = ?');
    const insertUser = db.prepare('INSERT INTO users (user, salt, hash, role) VALUES (?, ?, ?, ?)');
    const addMember = db.prepare('INSERT INTO business_members (user, business_id, role) VALUES (?, ?, ?)');
    const findMembership = db.prepare('SELECT role FROM business_members WHERE user = ? AND business_id = ?');
    const findMemberships = db.prepare('SELECT business_id, role FROM business_members WHERE user = ? ORDER BY rowid');
    const countBusinesses = db.prepare('SELECT COUNT(*) AS total FROM business_members WHERE user = ?');
    const findBusiness = db.prepare('SELECT data, version, plan, status, expires_at, ' + subscriptionState + ' AS subscription_state FROM businesses WHERE id = ?');
    const findPublished = db.prepare("SELECT data, version FROM businesses WHERE json_extract(data, '$.website.key') = ?");
    const insertBusiness = db.prepare('INSERT INTO businesses (id, data, version) VALUES (?, ?, 1)');
    const insertInstalledBusiness = db.prepare("INSERT INTO businesses (id, data, version, plan) VALUES (?, ?, 1, 'basic')");
    const updateBusiness = db.prepare(`
      UPDATE businesses SET data = ?, version = version + 1
      WHERE id = ? AND version = ? AND (${subscriptionState}) = 'active'
        AND EXISTS (
          SELECT 1 FROM business_members
          WHERE user = ? AND business_id = businesses.id
            AND (role = 'admin' OR (role = 'editor' AND ? IN ('catalog', 'offers', 'branches')))
        )
    `);

    function hasUsers() {
      return Boolean(countUsers.get().present);
    }

    function seedUsers(accounts) {
      transaction(db, () => {
        if (hasUsers()) return;
        for (const account of accounts) {
          insertUser.run(account.user, account.salt, account.hash, account.role);
          for (const id of account.businesses) addMember.run(account.user, id, account.role);
        }
        db.exec(`
          INSERT OR IGNORE INTO business_members (user, business_id, role)
          SELECT users.user, business_owners.business_id, users.role
          FROM business_owners
          JOIN users ON users.user = business_owners.username
          JOIN businesses ON businesses.id = business_owners.business_id
          ORDER BY business_owners.rowid
        `);
      });
    }

    function createBusiness(business, username) {
      return transaction(db, () => {
        if (countBusinesses.get(username).total >= 20) return false;
        insertBusiness.run(business.id, JSON.stringify(business));
        addMember.run(username, business.id, 'admin');
        return true;
      });
    }

    return {
      hasUsers,
      seedUsers,
      installBusiness(business, account) {
        transaction(db, () => {
          if (hasUsers() || db.prepare('SELECT 1 FROM businesses LIMIT 1').get()) {
            throw new Error('La base ya tiene datos.');
          }
          insertInstalledBusiness.run(business.id, JSON.stringify(business));
          insertUser.run(account.user, account.salt, account.hash, account.role);
          addMember.run(account.user, business.id, account.role);
        });
      },
      getUser: username => findUser.get(username),
      membership: (username, id) => findMembership.get(username, id),
      memberships: username => findMemberships.all(username),
      row: id => findBusiness.get(id),
      publishedRow: key => findPublished.get(key),
      createBusiness,
      saveBusiness: (id, data, version, username, section) =>
        updateBusiness.run(JSON.stringify(data), id, version, username, section).changes,
      close: () => db.close(),
    };
  } catch (problem) {
    db.close();
    throw problem;
  }
}
