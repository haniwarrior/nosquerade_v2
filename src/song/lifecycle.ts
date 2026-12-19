import {songPlayer,type SongPlayer} from './player';
/** iPad desktop UA needs the platform/touch exception; touch PCs alone aren't mobile. */
export function mobileAudioDevice(n:Pick<Navigator,'userAgent'|'platform'|'maxTouchPoints'>){return /Android|iPhone|iPad|iPod/i.test(n.userAgent)||n.platform==='MacIntel'&&n.maxTouchPoints>1;}
export function watchSongLifecycle(options:{account?:{getSnapshot:()=>{pubkey?:string};subscribe:(fn:()=>void)=>()=>void};mutes?:{display:(key:string,owner:string|null)=>string;subscribe:(fn:()=>void)=>()=>void}},player:SongPlayer=songPlayer){
 let owner=options.account?.getSnapshot().pubkey;
 const checkMute=()=>{const author=player.getSnapshot().author;const muted=(key:string)=>options.mutes?.display(key,owner??null)==='muted';if(author&&(muted(author)||player.hasMutedParent(muted)))player.stop();};
 const accountOff=options.account?.subscribe(()=>{const next=options.account?.getSnapshot().pubkey;if(next!==owner){owner=next;player.stop();}checkMute();});
 const visibility=()=>{if(document.hidden&&mobileAudioDevice(navigator))void player.pause();};
 const muteOff=options.mutes?.subscribe(checkMute),playerOff=player.subscribe(()=>{checkMute();if(player.getSnapshot().status==='playing')visibility();});
 const leave=()=>{player.stop();};document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',leave);
 return ()=>{accountOff?.();muteOff?.();playerOff();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',leave);player.stop();};
}
