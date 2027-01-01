// Public Merkury Market order controls, shared by live lookup and the snapshot build.
// A headline per-piece price is not necessarily a unit a customer can buy.
const decimal = s => typeof s === 'string' && /^\d{1,6}(?:[.,]\d{1,5})?$/.test(s) ? Number(s.replace(',', '.')) : undefined;
const same = (a,b) => Math.abs(a-b) < 0.00001;
const cents = v => Math.round(v*100+1e-8);
function picker(html,strip) {
  const block=html.match(/<select\b[^>]*id="changeCount"[^>]*>([\s\S]*?)<\/select>/i);
  if (!block) return;
  return {
    offers:Array.from(block[1].matchAll(/<option\s+value="([\d.,]+)"[^>]*>([\s\S]*?)<\/option>/gi),m=>[m[1],strip(m[2])]).slice(0,3),
    currentTotal:strip(html.match(/<span id="countedPrice">([^<]+)<\/span>/i)?.[1]),
  };
}
function sale({offers,currentTotal,price}) {
  if(!Array.isArray(offers)||offers.length<2||offers.length>3)return;
  const boxed=price?.match(/^(\d+(?:[.,]\d{1,2})?) zł \/ opk(?: Cena jednostkowa: (\d+(?:[.,]\d{1,2})?) zł \/ m2)?$/i);
  if(boxed){
    const packagePLN=decimal(boxed[1]);
    if(packagePLN && packagePLN===decimal(currentTotal) &&
       offers.every(([n,label],i)=>n===String(i+1) && label===n+' opk'))return {packagePLN};
    return;
  }
  const line=price?.match(/^(\d+(?:[.,]\d{1,2})?) zł \/ (m2|szt)\.?(?: Cena jednostkowa: (\d+(?:[.,]\d{1,2})?) zł \/ op\.)?$/i);
  const rate=decimal(line?.[1]), unit=line?.[2].toLowerCase(), pack=decimal(line?.[3]);
  const total=decimal(currentTotal);
  if(!rate||!total||!same(total,cents(total)/100)||!same(total,pack??rate))return;
  let quantity;
  for(let i=0;i<offers.length;i++){
    const [option,label]=offers[i];
    const value=decimal(option);
    if(!value)return;
    if(unit==='szt' && pack==null){
      if(value!==i+1 || (label!==value+' szt' && label!==value+' op. = '+value+' szt'))return;
      continue;
    }
    const parts=label.match(/^(\d+) op\. = (\d+(?:[.,]\d{1,5})?) (m2|szt)$/);
    if(!parts||Number(parts[1])!==i+1||unit!==parts[3]||!same(value,decimal(parts[2])))return;
    if(i===0)quantity=value;
    if(!same(value,(i+1)*quantity))return;
  }
  if(unit==='szt' && pack==null)return {piecePLN:rate};
  if((!pack && quantity!==1)||!quantity||cents(quantity*rate)!==cents(total))return;
  if(unit==='szt'&&(!Number.isInteger(quantity)||quantity>1000))return;
  if(unit==='m2'&&(quantity>100||quantity<.001))return;
  const carton=unit==='m2'?{packM2:quantity,priceM2:rate}:{pieces:quantity,priceEach:rate};
  return {packagePLN:total,carton};
}
module.exports={picker,sale};
