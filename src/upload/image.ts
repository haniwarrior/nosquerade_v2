import {allowedImage,imageSize,MAX_IMAGE_BYTES,type ImageQuality} from './settings';
export async function prepareImage(file:Blob,quality:ImageQuality,signal:AbortSignal):Promise<Blob>{
 signal.throwIfAborted();if(!allowedImage(file.type)||!file.size)throw Error('JPEG・PNG・WebP・GIF・AVIFの画像を選んでください。');
 if(file.size>MAX_IMAGE_BYTES)throw Error('画像ファイルが32MiBを超えています。');
 let bitmap:ImageBitmap;try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{throw Error('画像を読み込めませんでした。この形式を処理できない可能性があります。');}
 const canvas=document.createElement('canvas');
 try{
  signal.throwIfAborted();const size=imageSize(bitmap.width,bitmap.height,quality);if(quality===4)return file;canvas.width=size.width;canvas.height=size.height;
  const context=canvas.getContext('2d');if(!context)throw Error('画像縮小を利用できません。');context.drawImage(bitmap,0,0,size.width,size.height);
  const mime=file.type==='image/jpeg'?'image/jpeg':'image/png';
  const output=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('画像変換に失敗しました。')),mime,.86));
  signal.throwIfAborted();if(output.size>MAX_IMAGE_BYTES)throw Error('変換後の画像が32MiBを超えています。');return output;
 }finally{bitmap.close();canvas.width=0;canvas.height=0;}
}
