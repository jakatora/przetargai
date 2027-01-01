// Read public facts only for a Merkury Market SKU from the read-only local catalogue.
// No user-supplied URLs, redirects, cookies, credentials or address data.
const LIMIT = 3 * 1024 * 1024;
const money = v => typeof v === 'string' && /^\d{1,6}(?:[.,]\d\d?)?$/.test(v) ? Number(v.replace(',', '.')) : null;
const number = v => typeof v === 'string' && /^\d{1,4}(?:[.,]\d{1,4})?$/.test(v) ? Number(v.replace(',', '.')) : null;
const strip = s => s?.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g,' ').trim();
const equalPrice = (a,b) => Math.abs(a-b) < .021;
function validCard(card) {
  const match=card?.url?.match(/^https:\/\/www\.merkurymarket\.pl\/produkt\/[a-z0-9%._-]+,(\d{1,10})\.html$/i);
  return !!match && match[1]===card.sku && card.store==='merkurymarket';
}

function extractFacts(card,html,checkedAt) {
  if (!validCard(card) || html.length>LIMIT) return null;
  const canonical=html.match(/<link rel="canonical" href="([^"]+)"/i)?.[1]?.replace(/%2C/ig,',');
  if (canonical!==card.url) return null;
  const title=strip(html.match(/<h1\b[^>]*>([\s\S]{1,600}?)<\/h1>/i)?.[1]);
  if(!title) return null;
  const fields=new Map();
  for (const [,label,raw] of html.matchAll(/<div class="label">([^<]{1,100})<\/div>\s*<div class="value [^"]*">([^<]{1,100})<\/div>/g)) {
    const key=strip(label).replace(/:+$/,'');
    if(!fields.has(key))fields.set(key,strip(raw));
  }
  const shown=strip(html.match(/<p class="cena cena_hu_produkt[^"]*">([\s\S]{1,1600}?)<\/p>/i)?.[1]);
  const match=shown?.match(/^([\d,]+) zł \/ (m2|szt|op)\.?(?: Cena jednostkowa: ([\d,]+) zł \/ op\.)?$/i);
  const unit=match?.[2].toLowerCase();
  const price=money(match?.[1]),packPrice=money(match?.[3]);
  const w=number(fields.get('Szerokość (cm)')),length=number(fields.get('Długość (cm)'));
  const d=number(fields.get('Głębokość (cm)')),h=number(fields.get('Wysokość całkowita (cm)')||fields.get('Wysokość (cm)'));
  const facts={store:card.store,sku:card.sku,sourceUrl:card.url,name:title.slice(0,240),checkedAt,currency:'PLN'};
  if(unit==='szt' && price && !packPrice) facts.piecePLN=price;
  if(unit==='op' && price && !packPrice) facts.packagePLN=price;
  if(w||length||d||h) facts.dimensions={widthCm:w,lengthCm:length,depthCm:d,heightCm:h};
  const pack=number(fields.get('Ilość m2 w opakowaniu')),count=number(fields.get('Ilość sztuk w opakowaniu'));
  const use=fields.get('Przeznaczenie')?.toLowerCase()??'';
  const floor=/podłog/.test(use),wall=/ści(?:an|en)/.test(use);
  const area=fields.get('Zastosowanie')?.toLowerCase()??'';
  if(unit==='m2' && price && (floor||wall) && w && length && pack && count && Number.isInteger(count) &&
    w<=400 && length<=400 && pack<=100 && (!area.includes('zewn')||area.includes('wewn')) &&
    Math.abs(w*length*count/10000-pack)<=Math.max(0.01,pack*0.045)) {
    const calculated=Math.round((price*pack+1e-8)*100)/100;
    if(!packPrice || equalPrice(packPrice,calculated)){
      facts.tile={packM2:pack,count,appliesTo:floor&&wall?'both':floor?'floor':'wall',priceM2:price,calculated:!packPrice};
      facts.packagePLN=packPrice??calculated;
    }
  }
  return facts.dimensions||facts.piecePLN||facts.packagePLN?facts:null;
}

async function bodyText(response) {
  if (Number(response.headers.get('content-length'))>LIMIT || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const buffers=[];
  let bytes=0;
  for await (const chunk of response.body) {
    bytes+=chunk.length;
    if(bytes>LIMIT)return null;
    buffers.push(chunk);
  }
  return Buffer.concat(buffers).toString('utf8');
}
function createLookup(request=globalThis.fetch, now=Date.now) {
  const cache=new Map();
  let active=null, next=0;
  return async function lookup(card) {
    if(!validCard(card))return {status:404};
    const cached=cache.get(card.sku);
    if(cached && cached.until>now()) return cached.reply;
    if(active?.sku===card.sku)return active.promise;
    if(active || next>now())return {status:429};
    next=now()+1800;
    async function read() {
      const response=await request(card.url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'text/html'}});
      if(!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
        await response.body?.cancel();
        if([401,403,429].includes(response.status))next=now()+Math.max(900,Number(response.headers.get('retry-after'))||0)*1000;
        return {status:503};
      }
      const html=await bodyText(response);
      const data=html && extractFacts(card,html,new Date(now()).toISOString());
      return data?{status:200,data}:{status:422};
    }
    const promise=read().catch(()=>({status:503})).then(reply=>{
      if(cache.size>=1000)cache.delete(cache.keys().next().value);
      cache.set(card.sku,{reply,until:now()+(reply.status===200?6*3600000:60000)});
      return reply;
    }).finally(()=>{active=null;});
    active={sku:card.sku,promise};
    return promise;
  };
}
module.exports={ createLookup,extractFacts };
