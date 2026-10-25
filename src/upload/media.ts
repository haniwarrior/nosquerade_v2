import {allowedImage,MAX_IMAGE_BYTES,type ImageQuality} from './settings';
import {prepareImage} from './image';
export const VIDEO_TYPES=['video/mp4','video/webm','video/quicktime'] as const;
export const MAX_VIDEO_BYTES=200*1024*1024;
export const MEDIA_ACCEPT='image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';
export const allowedVideo=(type:string)=>VIDEO_TYPES.some(t=>t===type);
export const allowedMedia=(type:string)=>allowedImage(type)||allowedVideo(type);
export const maxMediaBytes=(type:string)=>allowedVideo(type)?MAX_VIDEO_BYTES:MAX_IMAGE_BYTES;
/** Container check only: codec/playback support is still the browser/server's decision. */
export async function prepareVideo(file:File,signal:AbortSignal):Promise<Blob>{
 signal.throwIfAborted();
 const ext=file.name.split('.').at(-1)?.toLowerCase(),expected:Record<string,string>={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'};
 if(!ext||expected[ext]!==file.type)throw Error('動画のファイル名・拡張子・MIMEが一致しません（MP4・WebM・MOV）。');
 if(!file.size||file.size>MAX_VIDEO_BYTES)throw Error('動画は空でない200MiB以内のファイルを選んでください。');
 const bytes=new Uint8Array(await file.slice(0,4096).arrayBuffer());signal.throwIfAborted();
 const word=(offset:number,size:number)=>String.fromCharCode(...bytes.slice(offset,offset+size));
 let valid=false;
 if(file.type==='video/webm'){
  if(bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3){
   for(let i=4;i<bytes.length-6;i++)if(bytes[i]===0x42&&bytes[i+1]===0x82&&bytes[i+2]===0x84&&word(i+3,4)==='webm'){valid=true;break;}
  }
 }else if(bytes.length>=12){
  const size=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0),box=word(4,4),brand=word(8,4);
  if(size>=8&&size<=file.size){
   if(file.type==='video/quicktime')valid=(box==='ftyp'&&brand==='qt  ')||['moov','mdat','wide'].includes(box);
   else valid=box==='ftyp'&&/^(?:isom|iso[2-9]|mp4[12]|avc1|dash|M4V |MSNV)$/.test(brand);
  }
 }
 if(!valid)throw Error('動画のコンテナー形式とMIMEが一致しないか、未対応の形式です。');
 return file;
}
/** One shared queue selects the existing image converter or untouched video bytes. */
export async function prepareMedia(file:File,quality:ImageQuality,signal:AbortSignal,image:typeof prepareImage=prepareImage):Promise<Blob>{
 const ext=file.name.split('.').at(-1)?.toLowerCase();
 if(allowedVideo(file.type)||['mp4','webm','mov'].includes(ext??''))return prepareVideo(file,signal);
 if(!allowedImage(file.type))throw Error('対応する画像またはMP4・WebM・MOV動画を選んでください。');
 return image(file,quality,signal);
}
