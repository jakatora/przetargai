// Read public facts only for a Merkury Market SKU from the read-only local catalogue.
// No user-supplied URLs, redirects, cookies, credentials or address data.
const { picker, sale } = require('./remont-tile-sale.cjs');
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
  const first=(...keys)=>number(keys.map(key=>fields.get(key)).find(Boolean));
  const table=/^(stół|stolik kawowy|ława) /i.test(title);
  const chair=/^(krzesło|fotel) /i.test(title);
  const w=first('Szerokość całkowita (cm)','Szerokość (cm)');
  const length=table?first('Długość przed rozłożeniem (cm)','Długość (cm)'):first('Długość (cm)');
  const d=first('Głębokość całkowita (cm)','Głębokość (cm)');
  const h=chair?first('Całkowita wysokość krzesła (cm)','Wysokość całkowita (cm)','Wysokość (cm)'):
    first('Wysokość całkowita (cm)','Wysokość (cm)');
  const facts={store:card.store,sku:card.sku,sourceUrl:card.url,name:title.slice(0,240),checkedAt,currency:'PLN'};
  if(unit==='szt' && price && !packPrice) facts.piecePLN=price;
  if(unit==='op' && price && !packPrice) facts.packagePLN=price;
  if(w||length||d||h) facts.dimensions={widthCm:w,lengthCm:length,depthCm:d,heightCm:h};
  // Use only explicitly labelled, paired measurements of the same top.
  if(table && w && h && length && first('Długość przed rozłożeniem (cm)')===length) {
    const extended=first('Długość po rozłożeniu (cm)');
    if(extended>length && extended<=600 && fields.get('Rozkładany blat')?.toLowerCase()!=='nie')
      facts.dimensions.extendedLengthCm=extended;
  }
  // The shop's lead time describes fulfilment, not the date of delivery.
  const status=strip(html.match(/<span class="value [^"]*\bjs-dostepnosc"[^>]*>([^<]{1,90})<\/span>/i)?.[1]);
  const time=strip(html.match(/<span class="value js-czas"[^>]*>([^<]{1,90})<\/span>/i)?.[1]);
  if(status==='Produkt na zamówienie') facts.onOrder=true;
  if(time && /^(?:do )?\d{1,3}(?:\s*[-–]\s*\d{1,3})? (?:dni roboczych|dni|dzień roboczy|godzin|h)$/i.test(time))
    facts.leadTime=time;
  const declared=number(fields.get('Ilość m2 w opakowaniu'));
  const count=number(fields.get('Ilość sztuk w opakowaniu')?.replace(/\s+szt\.?$/i,''));
  const use=fields.get('Przeznaczenie')?.toLowerCase()??'';
  const floor=/podłog/.test(use),wall=/ści(?:an|en)/.test(use);
  const area=fields.get('Zastosowanie')?.toLowerCase()??'';
  const choices=(floor||wall)&&w&&length&&/^(?:Gres|Glazura|Płytka|Mozaika|Terakota|Dekor)\s/i.test(title)
    ? picker(html,strip) : undefined;
  const order=choices && html.includes('rel="dodajDoKoszyka,'+card.sku+',') && sale({...choices,price:shown});
  if(choices) {
    if(!order) {
      delete facts.piecePLN;
      return facts.dimensions?facts:null;
    }
    Object.assign(facts,order);
    // A validated checkout price can still be incompatible with the size table.
    // Do not turn contradictory technical data into a ready-to-measure finish.
    if((declared && order.carton?.packM2 && Math.abs(declared-order.carton.packM2)>.00001) ||
       (count && order.carton?.pieces && count!==order.carton.pieces)){
      delete facts.carton;
      facts.conflicting=true;
      return facts;
    }
  }
  const pack=declared??order?.carton?.packM2;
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
