import {signerCall} from '../account/signer';
import type {Extension} from '../account/nip07';
import {bodyUrlOccurrences} from '../post/body';
import {prepareMedia} from './media';
import {prepareImage} from './image';
import {blossomUploader,type UploadedMedia,type UploadMedia,type AuthTemplate} from './blossom';
import type {ImageSettings} from './settings';
/** Shared metadata selection for normal posts and poll questions. */
export function attachmentTags(content:string,media:Iterable<UploadedMedia>){const urls=new Set(bodyUrlOccurrences(content));return [...media].filter(item=>urls.has(item.url)).map(item=>['imeta','url '+item.url,'m '+item.type,'x '+item.hash]);}
/** Existing upload identity checks, including a still-pending extension request lock. */
export async function signMediaAuth(base:AuthTemplate,owner:string,signal:AbortSignal,ports:{provider:()=>Extension|undefined;owner:()=>string|undefined;signing:()=>boolean;setSigning:(value:boolean)=>void}){
 if(ports.signing())throw Error('拡張側の署名要求への応答を待ってください。');
 const extension=ports.provider();if(!extension?.signEvent)throw Error('NIP-07の署名機能が見つかりません。');
 const key=await signerCall(extension,()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(key!==owner||ports.owner()!==owner)throw Error('拡張のアカウントが変更されました。ログインし直してください。');
 const value=await signerCall(extension,()=>{ports.setSigning(true);const pending=Promise.resolve().then(()=>extension.signEvent!(base));void pending.then(()=>ports.setSigning(false),()=>ports.setSigning(false));return pending;},signal);
 signal.throwIfAborted();const after=await signerCall(extension,()=>extension.getPublicKey(),signal);signal.throwIfAborted();if(after!==owner||ports.owner()!==owner||ports.provider()!==extension)throw Error('拡張のアカウントが変更されました。');return value;
}
/** One implementation of the existing sequential image/video upload lifecycle. */
export async function uploadDraftFiles(files:readonly File[],settings:ImageSettings,owner:string,signal:AbortSignal,ports:{current:()=>boolean;progress:(value:{current:number;total:number})=>void;added:(media:UploadedMedia)=>void;errors:(errors:string[])=>void;sign:(base:AuthTemplate,signal:AbortSignal)=>Promise<unknown>;signing:()=>boolean;prepare?:typeof prepareImage;upload?:UploadMedia}){
 const errors:string[]=[];
 for(let index=0;index<files.length;index++){
  if(!ports.current())break;ports.progress({current:index+1,total:files.length});
  try{const blob=await prepareMedia(files[index],settings.quality,signal,ports.prepare??prepareImage);if(!ports.current())break;
   const media=await (ports.upload??blossomUploader())(blob,settings.server,owner,ports.sign,signal);if(!ports.current())break;ports.added(media);
  }catch(error){if(!ports.current())break;errors.push(`${files[index].name.slice(0,150)}：${error instanceof Error?error.message:'メディアをアップロードできませんでした。'}`);ports.errors([...errors]);if(ports.signing()){errors.push('未決の署名要求があるため、残りのメディア処理を停止しました。');ports.errors([...errors]);break;}}
 }
}
