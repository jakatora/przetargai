// Used by the API and local Expo preview. A missing or incomplete index is not an empty result.
const lookup = require('./remont-product-facts.cjs').createLookup();
let index;
function openIndex(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file,{readOnly:true});
  if (db.prepare('PRAGMA user_version').get().user_version !== 1) {
    db.close();
    throw Error('Designer index unavailable');
  }
  const card=db.prepare("SELECT sku,store,url FROM products WHERE store='merkurymarket' AND sku=?");
  const sources=db.prepare('SELECT * FROM sources WHERE products>0').all();
  const page=db.prepare('SELECT products.id AS cursor, store, sku, name, url, image FROM idx JOIN products ON products.id=idx.rowid WHERE idx MATCH ? AND idx.rowid > ? ORDER BY idx.rowid LIMIT 21');
  const { withSupplement, withReferences }=require('./remont-designer-additions.cjs');
  return { card, ...withReferences(db, withSupplement(db, page, sources)) };
}

function searchProducts(req,res) {
  const send = (status, data) => {
    res.statusCode=status;
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control',status===200 ? 'public, max-age=600':'no-store');
    res.end(JSON.stringify(data));
  };
  const file=process.env.REMONT_DESIGNER_DB || (process.env.RAILWAY_VOLUME_MOUNT_PATH === '/data' ? '/data/remont-designer-20270101-v1.sqlite' : null);
  if (!file) return send(503,{error:'unavailable'});
  const params = new URL(req.url,'http://localhost').searchParams;
  const store = params.get('store');
  if (params.has('facts')) {
    const sku=params.get('facts');
    if(store!=='merkurymarket'||!/^\d{1,10}$/.test(sku)||params.size!==2) return send(400,{error:'invalid'});
    try {
      index ??= openIndex(file);
      const card=index.card.get(sku);
      if(!card)return send(404,{error:'unknown'});
      lookup(card).then(({status,data})=>send(status,data??{error:status===429?'busy':'unavailable'}))
        .catch(()=>{if(!res.headersSent)send(503,{error:'unavailable'});});
    }catch{send(503,{error:'unavailable'});}
    return;
  }
  const terms = (params.get('terms')??'').split(' ');
  const after = Number(params.get('after')??'0');
  if (terms.length>12 || terms.some(t=>!/^[a-z0-9.]{1,60}$/.test(t)) ||
    !Number.isSafeInteger(after) || after<0 ||
    (store && !['leroymerlin','bricomarche','castorama','merkurymarket'].includes(store))) return send(400,{error:'invalid'});
  try {
    index ??= openIndex(file);
    const query = terms.map(t=>'"'+t.replaceAll('.','d')+'"').join(' AND ')+(store?' AND "shop'+store+'"':'');
    const hits = index.page.all(query,after);
    const items = hits.slice(0,20);
    return send(200,{items, after:hits.length>20?items.at(-1).cursor:null, sources:index.sources});
  } catch {
    return send(503,{error:'unavailable'});
  }
}
module.exports = { searchProducts };
