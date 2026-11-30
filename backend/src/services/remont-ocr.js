import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createWorker} from 'tesseract.js';
import sharp from 'sharp';

// Optical character recognition stays inside this backend. No paid AI call and
// no receipt image is sent to a language-data CDN. Only trained models are cached.
// https://github.com/naptha/tesseract.js/blob/master/docs/api.md
export async function readRemontReceipt(bytes){
  const cachePath=join(dirname(process.env.DATABASE_PATH??'/data/przetargai.db'),'remont-ocr-models');
  mkdirSync(cachePath,{recursive:true});
  let worker,expired=false,timer;
  const job=(async()=>{
    const prepared=await sharp(bytes,{limitInputPixels:12_000_000,failOn:'error'}).rotate().resize({width:1800,height:2600,fit:'inside',withoutEnlargement:true}).grayscale().normalize().png().toBuffer();
    worker=await createWorker(['pol','eng'],1,{cachePath,errorHandler:()=>{}});
    if(expired){await worker.terminate();throw Error('ocr_timeout');}
    const result=await worker.recognize(prepared);
    return {text:result.data.text,confidence:result.data.confidence};
  })();
  try{return await Promise.race([job,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ocr_timeout')),60_000);})]);}
  finally{expired=true;clearTimeout(timer);if(worker)await worker.terminate();}
}
