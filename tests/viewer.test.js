// Open reading must never turn into open writing or open backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

test('only the owner may write, delete or touch backups', () => {
  assert.ok(!/allow [^;]*\b(write|create|update)\b[^;]*if\s+(isOwnerLog|true)/.test(rules));
  assert.ok(!/allow [^;]*delete[^;]*if\s+(isOwnerLog|true)/.test(rules));
  const backups = rules.slice(rules.indexOf('match /backups/'), rules.indexOf('match /foods/'));
  assert.ok(!/isOwnerLog|if true/.test(backups));
});

test('open reading is limited to the owner id and the three log collections', () => {
  const reads = [...rules.matchAll(/allow read: if (\w+)\(uid\)/g)].map((m) => m[1]);
  assert.equal(reads.length, 3);
  assert.ok(reads.every((f) => f === 'isOwnerLog'));
  assert.ok(!/if true/.test(rules));
});
