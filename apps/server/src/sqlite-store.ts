import { DatabaseSync } from 'node:sqlite';
import type { Dashboard } from '@tallyboard/core';
import type { DashboardStore } from '@tallyboard/core/service';

/** Keeps dashboards in a SQLite file. Use ":memory:" for one that disappears with the process. */
export function sqliteStore(file: string): DashboardStore & { close(): void } {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS owners (id TEXT PRIMARY KEY) STRICT');
  db.exec(
    'CREATE TABLE IF NOT EXISTS dashboards (owner TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (owner, id)) STRICT',
  );
  const list = db.prepare('SELECT body FROM dashboards WHERE owner = ? ORDER BY rowid');
  const put = db.prepare(
    'INSERT INTO dashboards (owner, id, body) VALUES (?, ?, ?) ON CONFLICT (owner, id) DO UPDATE SET body = excluded.body',
  );
  const addOwner = db.prepare('INSERT INTO owners (id) VALUES (?) ON CONFLICT DO NOTHING');
  const remove = db.prepare('DELETE FROM dashboards WHERE owner = ? AND id = ?');
  return {
    list: (owner) => list.all(owner).map((row) => JSON.parse(String(row.body)) as Dashboard),
    put: (owner, dashboard) => void put.run(owner, dashboard.id, JSON.stringify(dashboard)),
    delete: (owner, id) => void remove.run(owner, id),
    isNewOwner: (owner) => addOwner.run(owner).changes === 1,
    close: () => db.close(),
  };
}
