// Produced by scripts/designer-extend.mjs delta against the v10 catalog.
// The mounted index is read-only. Keep the same FTS syntax and row numbers
// as merge() so a cursor is valid across deploys and after a full rebuild.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { gunzipSync } = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');

function withSupplement(db, page, sources) {
  const format = sources.find(s => s.store === 'castorama');
  if (format?.created !== '2027-01-01T13:43:29.108Z') return { page, sources };
  const path = join(__dirname, 'remont-designer-v11.json.gz');
  const { base, lastId, created, rows } = JSON.parse(gunzipSync(readFileSync(path)));
  if (base.length !== sources.length ||
      !base.every(b => sources.some(s => s.store === b.store && s.products === b.products)) ||
      db.prepare('SELECT MAX(id) AS id FROM products').get().id !== lastId) {
    return { page, sources };
  }
  const manifest = new Map(sources.map(s => [s.store, { ...s }]));
  const images = new Map();
  const extra = new DatabaseSync(':memory:');
  extra.exec('CREATE VIRTUAL TABLE additions USING fts5(words,store UNINDEXED,sku UNINDEXED,name UNINDEXED,url UNINDEXED,image UNINDEXED)');
  const add = extra.prepare('INSERT INTO additions(rowid,words,store,sku,name,url,image) VALUES(?,?,?,?,?,?,?)');
  let cursor = lastId;
  for (const { store, sku, url, image, words, name, photoOnly } of rows) {
    if (photoOnly) {
      images.set(url, image);
      continue;
    }
    const source = manifest.get(store);
    source.products++;
    source.created = created;
    add.run(++cursor, 'shop' + store + ' ' + words, store, sku, name, url, image);
  }
  const additions = extra.prepare('SELECT rowid AS cursor,store,sku,name,url,image FROM additions WHERE additions MATCH ? AND rowid > ? ORDER BY rowid LIMIT ?');
  return {
    sources: [...manifest.values()],
    page: {
      all(query, after) {
        const hits = after < lastId ? page.all(query, after) : [];
        for (const hit of hits) {
          if (!hit.image && images.has(hit.url)) hit.image = images.get(hit.url);
        }
        if (hits.length < 21) hits.push(...additions.all(query, after, 21 - hits.length));
        return hits;
      }
    }
  };
}
module.exports = { withSupplement };
