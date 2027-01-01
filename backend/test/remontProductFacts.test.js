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
function salePage(price,amount,unit,total){
  return page(price)+'<select id="changeCount">'+[1,2,3].map(i=>{
    const n=Number((amount*i).toFixed(4));
    return '<option value="'+n+'">'+i+' op. = '+n+' '+unit+'</option>';
  }).join('')+'</select><span id="countedPrice">'+total+'</span><button rel="dodajDoKoszyka,151995,0">do koszyka</button>';
}
test('Validated order options give the area when the specification omits it, without inventing piece counts',()=>{
  const html=salePage('109,00 ZŁ / m2 Cena jednostkowa: 156,96 zł / op.',1.44,'m2','156,96')
    .replace('Ilość m2 w opakowaniu','Other');
  const result=extractFacts(card,html,'2027-01-01');
  assert.equal(result.tile.packM2,1.44);
  assert.deepEqual(result.carton,{packM2:1.44,priceM2:109});
  const noCount=extractFacts(card,html.replace('Ilość sztuk w opakowaniu','Other'),'2027-01-01');
  assert.equal(noCount.tile,undefined);
  assert.equal(noCount.packagePLN,156.96);
  assert.equal(noCount.carton.pieces,undefined);
  for(const changed of [html.replace('2.88 m2','2.89 m2'),html.replace('4.32"','40"'),html.replace('156,96</span>','150,00</span>'),html.replace('151995,0','151996,0')]){
    const data=extractFacts(card,changed,'2027-01-01');
    assert.equal(data.packagePLN,undefined);
    assert.equal(data.carton,undefined);
  }
});
test('A pack label alone cannot override the size table or imply a price per square metre',()=>{
  const html=salePage('109,00 ZŁ / m2 Cena jednostkowa: 156,96 zł / op.',1.44,'m2','156,96');
  const conflict=extractFacts(card,html.replace('1,44','1,42'),'2027-01-01');
  assert.equal(conflict.conflicting,true);
  assert.equal(conflict.tile,undefined);
  assert.equal(conflict.carton,undefined);
  const boxed=salePage('26,99 ZŁ / opk',1,'opk','26,99').replace(/\d op\. = /g,'');
  const result=extractFacts(card,boxed,'2027-01-01');
  assert.equal(result.packagePLN,26.99);
  assert.equal(result.tile,undefined);
  assert.equal(extractFacts(card,boxed.replace('2 opk','3 opk'),'2027-01-01').packagePLN,undefined);
});
test('A carton of 22 mosaic sheets is one purchase, not a 22-fold price change',()=>{
  const html=salePage('16,90 ZŁ / szt Cena jednostkowa: 371,80 zł / op.',22,'szt','371,80')
    .replace('Gres testowy','Mozaika testowa').replace('Ilość sztuk w opakowaniu','Other');
  const data=extractFacts(card,html,'2027-01-01');
  assert.deepEqual(data.carton,{pieces:22,priceEach:16.9});
  assert.equal(data.packagePLN,371.8);
  assert.equal(data.piecePLN,undefined);
  assert.equal(data.tile,undefined);
  assert.equal(extractFacts(card,html.replace('16,90','15,90'),'2027-01-01').packagePLN,undefined);
});
test('A one-piece package and a square-metre carton retain different units',()=>{
  const byPiece=extractFacts(card,salePage('16,90 ZŁ / szt',1,'szt','16,90'),'2027-01-01');
  assert.equal(byPiece.piecePLN,16.9);
  const one=salePage('119,00 ZŁ / m2',1,'m2','119,00').replace('Ilość m2 w opakowaniu','Other');
  const box=extractFacts(card,one,'2027-01-01');
  assert.equal(box.tile,undefined);
  assert.equal(box.carton.packM2,1);
  assert.equal(box.packagePLN,119);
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
