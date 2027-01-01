import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { withSupplement } from '../src/services/remont-designer-additions.cjs';

const patch = JSON.parse(gunzipSync(readFileSync(new URL('../src/services/remont-designer-v11.json.gz', import.meta.url))));
const sources = patch.base.map(s => ({ ...s, created: '2027-01-01T13:43:29.108Z' }));
function fixtures(t, get = () => []) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE products(id INTEGER PRIMARY KEY)');
  db.prepare('INSERT INTO products(id) VALUES (?)').run(patch.lastId);
  const page = {all:get};
  return {db,page,...withSupplement(db,page,sources)};
}

test('supplements v10 without mutating the manifest or applying twice to another snapshot',t=>{
  const result=fixtures(t);
  assert.equal(result.sources.reduce((n,x)=>n+x.products,0),2402928);
  assert.equal(sources.find(x=>x.store==='castorama').products,50049);
  assert.equal(withSupplement(result.db,result.page,result.sources).page,result.page);
  result.db.exec('INSERT INTO products(id) VALUES (3000000)');
  assert.equal(withSupplement(result.db,result.page,sources).page,result.page);
});
test('all additional cards preserve direct URLs, seller store, cursors and search terms',t=>{
  const {page}=fixtures(t);
  let i=patch.lastId;
  for (const row of patch.rows.filter(r=>!r.photoOnly)){
    assert.equal(row.store,'castorama');
    const hits=page.all('"shopcastorama" AND "'+row.sku+'"',0);
    assert.deepEqual(hits.map(h=>[h.cursor,h.url,h.sku,h.image,h.name]),[[++i,row.url,row.sku,row.image,row.name]]);
  }
  assert.equal(i,2402928);
  assert.equal(page.all('"shopleroymerlin" AND "5903855109148"',0).length,0);
});
test('shares the 21st lookahead record between the old and new ranges',t=>{
  const {page}=fixtures(t,()=>Array.from({length:20},(_,i)=>({cursor:i+1})));
  const query='"shopcastorama" AND "materac"';
  const first=page.all(query,0);
  assert.equal(first.length,21);
  const second=page.all(query,patch.lastId);
  assert.equal(second.length,21);
  assert.equal(second[0].cursor,first.at(-1).cursor);
  const third=page.all(query,second[19].cursor);
  assert.equal(third[0].cursor,second[20].cursor);
});
test('supplements missing photo URLs only for the precise original URL',t=>{
  const records=patch.rows.filter(c=>c.photoOnly);
  assert.equal(records.length,1182);
  assert.equal(records.filter(c=>c.store==='castorama').length,1176);
  assert.equal(records.filter(c=>c.store==='bricomarche').length,6);
  assert.equal(new Set(records.map(c=>c.url)).size,records.length);
  assert.ok(records.some(c=>c.url.endsWith('/3663602428725_CAPL.prd') && c.image.includes('~3663602428725_')));
  let url;
  const {page}=fixtures(t,()=>[{url,image:null},{url,image:'existing'},{url:url+'?different',image:null}]);
  for(const item of records){
    url=item.url;
    const hits=page.all('"shopmerkurymarket"',1);
    assert.deepEqual(hits.slice(0,3).map(h=>h.image),[item.image,'existing',null]);
  }
});
