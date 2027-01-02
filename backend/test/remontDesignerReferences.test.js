import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { withReferences } from '../src/services/remont-designer-additions.cjs';

const patch = JSON.parse(gunzipSync(readFileSync(new URL('../src/services/remont-designer-v12.json.gz', import.meta.url))));
const sources = patch.base.map(b => ({ ...b, ...patch.snapshot.find(s => s.store === b.store) }));
const label = patch.references.find(a => a.codes.includes('4003992570830'));
const tile = patch.references.find(a => a.codes.includes('3513539'));
const code = '"4003992570830"';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE products(id INTEGER PRIMARY KEY, store, sku, name, url, image);
    CREATE VIRTUAL TABLE idx USING fts5(words,content='',detail=none,columnsize=0);`);
  function add(row, words) {
    db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?)').run(row.id,row.store,row.sku,words,row.url,null);
    db.prepare('INSERT INTO idx(rowid,words) VALUES (?,?)').run(row.id,words+' shop'+row.store);
  }
  add({id:9050,store:'castorama',sku:'4003992570830',url:'castorama'}, 'panel 4003992570830');
  add(label, 'panel lugano');
  add(tile, 'gres black');
  db.prepare('INSERT INTO products(id) VALUES (?)').run(patch.lastId);
  const page = db.prepare('SELECT products.id AS cursor, store, sku, name, url, image FROM idx JOIN products ON products.id=idx.rowid WHERE idx MATCH ? AND idx.rowid > ? ORDER BY idx.rowid LIMIT 21');
  const base = {sources, page, images:new Map([[label.url,'previous-image']])};
  return {db,base, ...withReferences(db, base)};
}

test('joins verified numbers to the right product and keeps separate offers for one barcode', t => {
  const {db,page} = fixture(t);
  const both = page.all(code,0);
  assert.deepEqual(both.map(h => h.cursor), [9050,label.id]);
  assert.equal(both[1].image,'previous-image');
  assert.equal(page.all(code,9050)[0].cursor, label.id);
  assert.equal(page.all(code,label.id).length,0);
  assert.equal(page.all(code+' AND "shopbricomarche" AND "lugano"',0).length,1);
  assert.equal(page.all(code+' AND "shopcastorama"',0).length,1);
  assert.equal(page.all(code+' AND "shopleroymerlin"',0).length,0);
  assert.equal(page.all(code+' AND "gres"',0).length,0);
  assert.equal(page.all('"3513539" AND "shopmerkurymarket"',0)[0].sku,'151995');
  db.prepare("UPDATE products SET url='changed' WHERE id=?").run(tile.id);
  assert.equal(page.all('"3513539"',0).length,0);
});

test('includes Merkury door numbers and both package labels for Brico cabinets', () => {
  const door = patch.references.find(c => c.codes.includes('4828967'));
  assert.equal(door.store,'merkurymarket');
  assert.equal(door.sku,'223046');
  const unit = patch.references.find(c => c.codes.includes('5906365463045'));
  assert.equal(unit.sku,'szafka-kuchenna-a80-wiszaca-2d0s-dsm-bialy');
  assert.ok(unit.codes.includes('5906365457419'));
  for (const card of patch.references) {
    assert.ok(card.id > 0 && card.id <= patch.lastId);
    assert.ok(card.codes.every(code => /^\d{6,14}$/.test(code)));
  }
});

test('retains the lookahead cursor and removes repeated matches', t => {
  const {db,base} = fixture(t);
  const rows = [...Array.from({length:20},(_,i)=>({cursor:i+1})),{cursor:label.id+1}];
  const {page} = withReferences(db,{...base,page:{all:(_,after)=>rows.filter(r=>r.cursor>after)}});
  assert.equal(page.all(code,0).at(-1).cursor,label.id);
  assert.deepEqual(page.all(code,20).map(h=>h.cursor),[label.id,label.id+1]);
  rows.splice(20,0,{cursor:label.id});
  assert.deepEqual(page.all(code+' AND '+code,20).map(h=>h.cursor),[label.id,label.id+1]);
});

test('requires a matching manifest and supports both a rebuilt index and a read-only overlay', t => {
  const {db,base,page,sources:updated,lastId} = fixture(t);
  assert.equal(lastId,2402953);
  assert.equal(updated.find(s=>s.store==='bricomarche').products,3018);
  assert.equal(page.all('"shopbricomarche"',patch.lastId).length,21);
  assert.equal(page.all('"shopbricomarche"',patch.lastId+20).length,5);
  for (const change of [{products:1},{created:'other'}]) {
    const wrong = {...base,sources:[{...sources[0],...change},...sources.slice(1)]};
    assert.equal(withReferences(db,wrong),wrong);
  }
  db.prepare('INSERT INTO products(id) VALUES (?)').run(lastId);
  assert.equal(withReferences(db,base),base);
  const rebuilt = withReferences(db,{...base,sources:updated});
  assert.deepEqual(rebuilt.sources,updated);
  assert.equal(rebuilt.page.all(code,0).length,2);
  assert.equal(rebuilt.page.all('"shopbricomarche"',patch.lastId).length,0);
});
