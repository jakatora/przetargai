import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import router from '../src/routes/remont.js';

test('Designer search is isolated from pricing and never reports empty results for a missing index', async (t)=>{
  const app=express();
  app.use('/api/remont',router);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/remont/';
  const get=path=>fetch(base+path);
  const path='designer/products?terms=plytka%20czarn%20finishcandidate&store=bricomarche';
  const page=await get(path);
  if(process.env.REMONT_DESIGNER_DB) {
    assert.equal(page.status,200);
    const {items}=await page.json();
    assert(items.some(hit=>hit.store==='bricomarche' && hit.name.includes('Toronto')));
    assert.equal((await get('designer/products?terms=%22')).status,400);
    assert.equal((await get('designer/products?facts=abc&store=merkurymarket')).status,400);
    assert.equal((await get('designer/products?facts=151995&store=bricomarche')).status,400);
    assert.equal((await get('designer/products?facts=151995&store=merkurymarket&url=test')).status,400);
    assert.equal((await get('designer/products?facts=0000000000&store=merkurymarket')).status,404);
  } else {
    assert.equal(page.status,503);
  }
  assert.equal((await get('pricing/health')).status,200);
});
