import assert from 'node:assert/strict';
import test from 'node:test';
import facts from '../src/services/remont-product-facts.cjs';
const {createLookup,extractFacts}=facts;
function fixture(name,fields,extra=''){
  const c={store:'merkurymarket',sku:'91',url:'https://www.merkurymarket.pl/produkt/test-mebla,91.html'};
  const html='<link rel="canonical" href="'+c.url+'"/><h1>'+name+'</h1><p class="cena cena_hu_produkt">100,00 ZŁ / szt</p>'+extra+
    Object.entries(fields).map(([k,v])=>'<div class="label">'+k+':</div><div class="value product">'+v+'</div>').join('');
  return extractFacts(c,html,'2027-01-01');
}
test('Chair uses full height instead of seat height and retains the fulfilment period',()=>{
  const fields={'Szerokość (cm)':47,'Głębokość (cm)':42,'Wysokość do siedziska (cm)':46};
  const metadata='<span class="value zamowienie js-dostepnosc">Produkt na zamówienie</span>'+
    '<span class="value js-czas" style="vertical-align: top;">do 28 dni roboczych</span>';
  const chair=fixture('Krzesło testowe',{...fields,'Całkowita wysokość krzesła (cm)':105},metadata);
  assert.deepEqual(chair.dimensions,{widthCm:47,depthCm:42,lengthCm:null,heightCm:105});
  assert.equal(chair.onOrder,true);
  assert.equal(chair.leadTime,'do 28 dni roboczych');
  assert.equal(fixture('Krzesło testowe',fields).dimensions.heightCm,null);
  assert.equal(fixture('Szafa testowa',fields,metadata.replace('do 28 dni roboczych','dowolny tekst')).leadTime,undefined);
});
test('Closed and extended table lengths are validated independently of parcel sizes',()=>{
  const fields={'Szerokość (cm)':90,'Wysokość (cm)':76,'Długość przed rozłożeniem (cm)':140,'Długość po rozłożeniu (cm)':190,'Długość paczki (cm)':203};
  assert.deepEqual(fixture('Stół rozkładany',fields).dimensions,{widthCm:90,heightCm:76,depthCm:null,lengthCm:140,extendedLengthCm:190});
  assert.equal(fixture('Komoda test',fields).dimensions.lengthCm,null);
  for (const extra of [{'Długość po rozłożeniu (cm)':80},{'Długość przed rozłożeniem (cm)':'100-140'},{'Rozkładany blat':'nie'},{'Długość po rozłożeniu (cm)':700}])
    assert.equal(fixture('Stół rozkładany',{...fields,...extra}).dimensions.extendedLengthCm,undefined);
});
const card={store:'merkurymarket',sku:'151995',url:'https://www.merkurymarket.pl/produkt/gres-solace-black-high-glossy-rekt-6060,151995.html'};
// source: https://www.merkurymarket.pl/produkt/gres-solace-black-high-glossy-rekt-6060,151995.html
const page=(price='109,00 ZŁ / m<sup>2</sup> Cena jednostkowa: 156,96 zł / op.')=>
  '<link rel="canonical" href="'+card.url+'"/><h1>Gres testowy</h1><p class="cena cena_hu_produkt ">'+price+'</p>'+
  Object.entries({'Szerokość (cm)':60,'Długość (cm)':60,'Ilość m2 w opakowaniu':'1,44','Ilość sztuk w opakowaniu':4,'Przeznaczenie':'podłoga i ściana'})
    .map(([k,v])=>'<div class="label">'+k+':</div><div class="value large-5">'+v+'</div>').join('');
test('Product facts distinguish packs from single units, rejecting mismatched identity or totals',()=>{
  const result=extractFacts(card,page(),'2027-01-01');
  assert.equal(result.packagePLN,156.96);
  assert.equal(result.tile.appliesTo,'both');
  assert.equal(result.piecePLN,undefined);
  assert.equal(extractFacts(card,page('109,00 ZŁ / m2'),'now').tile.calculated,true);
  assert.equal(extractFacts(card,page('22,50 ZŁ / szt'),'now').piecePLN,22.5);
  assert.equal(extractFacts(card,page('22,50 ZŁ / szt Cena jednostkowa: 90 zł / op.'),'now').piecePLN,undefined);
  assert.equal(extractFacts(card,page().replace('156,96','144,00'),'now').packagePLN,undefined);
  assert.equal(extractFacts(card,page().replace('151995','123456'),'now'),null);
  assert.equal(extractFacts(card,page().replace('1,44','3,44'),'now').tile,undefined);
});
test('Product facts use indexed merchant URLs, coalesce in-flight calls and expire after six hours',async()=>{
  let t=1000,calls=0;
  const lookup=createLookup(async (url,options)=>{
    calls++;
    assert.equal(url,card.url);assert.equal(options.redirect,'error');
    return new Response(page(),{headers:{'content-type':'text/html'}});
  },()=>t);
  assert.equal((await lookup({...card,url:'https://example.com/'})).status,404);
  assert.equal((await lookup({...card,sku:'123'})).status,404);
  const responses=await Promise.all([lookup(card),lookup(card)]);
  assert.equal(responses[0].status,200);
  assert.equal(responses[1].data.tile.count,4);
  await lookup(card);assert.equal(calls,1);
  t+=6*3600000;
  await lookup(card);assert.equal(calls,2);
});
test('Product facts back off on retailer refusal and never return an invented price',async()=>{
  let t=1000,calls=0;
  const lookup=createLookup(async()=>{calls++;return new Response(null,{status:429});},()=>t);
  assert.equal((await lookup(card)).status,503);
  t+=120000;
  assert.equal((await lookup(card)).status,429);
  assert.equal(calls,1);
});
