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
  const patch = JSON.parse(gunzipSync(readFileSync(path)));
  const { base, lastId } = patch;
  if (base.length !== sources.length ||
      !base.every(b => sources.some(s => s.store === b.store && s.products === b.products)) ||
      db.prepare('SELECT MAX(id) AS id FROM products').get().id !== lastId) {
    return { page, sources };
  }
  return applySupplement(page, sources, patch);
}

function applySupplement(page, sources, { rows, created, lastId }, previousImages) {
  const manifest = new Map(sources.map(s => [s.store, { ...s }]));
  const images = new Map(previousImages);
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
    lastId: cursor,
    images,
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

// Local labels are not part of v10's contentless FTS index. Match only known
// product identities from this snapshot, preserving all other AND terms.
function withReferences(db, original) {
  const path = join(__dirname, 'remont-designer-v12.json.gz');
  const patch = JSON.parse(gunzipSync(readFileSync(path)));
  const expected = patch.base.map(b => ({
    ...b, created: patch.snapshot.find(s => s.store === b.store).created
  }));
  const lastId = original.lastId ?? db.prepare('SELECT MAX(id) AS id FROM products').get().id;
  function matches(id) {
    return lastId === id && expected.length === original.sources.length &&
      expected.every(b => original.sources.some(s => s.store === b.store &&
        s.products === b.products && s.created === b.created));
  }
  let current = original;
  if (matches(patch.lastId)) {
    current = applySupplement(original.page, original.sources, patch, original.images);
  } else {
    // A compact rebuild already contains the new rows and photo repairs.
    let end = patch.lastId;
    for (const row of patch.rows) {
      if (row.photoOnly) continue;
      const source = expected.find(s => s.store === row.store);
      source.products++;
      source.created = patch.created;
      end++;
    }
    if (!matches(end)) return original;
  }
  const byTerm = new Map();
  for (const entry of patch.references) {
    for (const code of entry.codes) {
      const term = '"' + code + '"';
      if (!byTerm.has(term)) byTerm.set(term, []);
      byTerm.get(term).push(entry);
    }
  }
  const product = db.prepare('SELECT id AS cursor,store,sku,name,url,image FROM products WHERE id=?');
  // A rowid equality constraint alone is unreliable with contentless detail=none FTS.
  const next = db.prepare('SELECT rowid FROM idx WHERE idx MATCH ? AND rowid > ? ORDER BY rowid LIMIT 1');
  return {
    ...current,
    page: {
      all(query, after) {
        const hits = current.page.all(query, after);
        if (!/"[0-9]{6,14}"/.test(query)) return hits;
        const terms = query.split(' AND ');
        const candidates = new Set(terms.flatMap(term => byTerm.get(term) ?? []));
        if (!candidates.size) return hits;
        const seen = new Set(hits.map(item => item.cursor));
        for (const ref of candidates) {
          if (ref.id <= after || seen.has(ref.id)) continue;
          const item = product.get(ref.id);
          if (!item || item.store !== ref.store || item.sku !== ref.sku || item.url !== ref.url) continue;
          const rest = terms.filter(t => !ref.codes.some(code => t === '"' + code + '"'));
          if (rest.length && next.get(rest.join(' AND '), ref.id - 1)?.rowid !== ref.id) continue;
          if (!item.image && current.images?.has(item.url)) item.image = current.images.get(item.url);
          hits.push(item);
          seen.add(ref.id);
        }
        return hits.sort((a,b) => a.cursor - b.cursor).slice(0,21);
      }
    }
  };
}

module.exports = { withSupplement, withReferences };
