export const IMAGE_SERVERS=['https://cdn.nostrcheck.me','https://nostr.download','https://blossom.primal.net'] as const;
export type ImageServer=typeof IMAGE_SERVERS[number];
export type ImageQuality=1|2|3|4;
export interface ImageSettings {server:ImageServer;quality:ImageQuality}
export const DEFAULT_IMAGES:ImageSettings={server:IMAGE_SERVERS[0],quality:2};
export const QUALITY_LABELS=['軽量（長辺最大960px）','標準（長辺最大1920px）','高画質（長辺最大2560px）','オリジナル（縮小なし）'] as const;
export function imageSettings(value:unknown):ImageSettings{
 const v=value as Partial<ImageSettings>|null;
 return {server:v&&IMAGE_SERVERS.includes(v.server as ImageServer)?v.server!:DEFAULT_IMAGES.server,quality:v&&[1,2,3,4].includes(v.quality as number)?v.quality!:DEFAULT_IMAGES.quality};
}
export const IMAGE_TYPES=['image/jpeg','image/png','image/webp','image/gif','image/avif'] as const;
export const allowedImage=(type:string)=>IMAGE_TYPES.some(t=>t===type);
export const MAX_IMAGE_BYTES=32*1024*1024,MAX_IMAGE_PIXELS=40_000_000;
export function imageSize(width:number,height:number,quality:ImageQuality){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>MAX_IMAGE_PIXELS)throw Error('画像が大きすぎるか、サイズが不正です（最大4000万画素）。');
 const scale=Math.min(1,[960,1920,2560,Infinity][quality-1]/Math.max(width,height));return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
export function appendImageUrl(current:string,url:string){return current+(current.length&&!current.endsWith('\n')?'\n':'')+url;}
