import {useContext,useEffect,useMemo,useReducer,useState,useSyncExternalStore} from 'react';
import type {BookmarkController} from '../bookmarks/controller';
import {BookmarkView,bookmarkText} from '../bookmarks/view';
import {bookmarkDestination} from '../bookmarks/data';
import {shortenedUrl} from '../post/body';
import type {Lookup} from '../nostr/repository';
import {MuteContext} from '../mute/context';
import {SwipeMenuCard} from './SwipeMenuCard';
import {SwipeMenuController} from '../swipeMenu/controller';
import {useSwipeMenuDismiss} from '../swipeMenu/dismiss';
import '../styles/bookmarks.css';
const none=()=>()=>{};
function Scope({private:secret}:{private?:boolean}){return <svg width="16" height="16" viewBox="0 0 24 24" role="img" aria-label={secret?'非公開':'公開'} fill="none" stroke="currentColor" strokeWidth="1.8">{secret?<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>:<><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>}</svg>;}
export function BookmarkList({controller,lookup,active,back,open,notice}:{controller:BookmarkController;lookup:Lookup;active:boolean;back:()=>void;open:(token:string)=>void;notice:(text:string)=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),mute=useContext(MuteContext);
 const protection=useSyncExternalStore(mute?.store.subscribe??none,()=>mute?.store.getSnapshot(),()=>mute?.store.getSnapshot());
 const [page,setPage]=useState(controller.page),[query,setQuery]=useState(controller.search),[revision,refresh]=useReducer(n=>n+1,0),[scan,setScan]=useState(false),[error,setError]=useState<string>();
 const view=useMemo(()=>new BookmarkView(lookup),[lookup,state.owner]),menus=useMemo(()=>new SwipeMenuController(()=>()=>{}),[state.owner]);
 useEffect(()=>{setPage(controller.page);setQuery(controller.search);setError(undefined);setScan(false);},[state.owner,controller]);
 const muted=(key:string)=>!!mute&&mute.store.display(key,mute.viewer??null)==='muted';
 useEffect(()=>{if(!active)return;void controller.load().catch(()=>{});return ()=>{controller.cancel();view.stop();menus.reset();};},[active,controller,view,menus]);
 useSwipeMenuDismiss(menus,active,'bookmarks');
 useEffect(()=>{if(!active)return;const hide=()=>{view.stop();menus.reset();};window.addEventListener('pagehide',hide);return ()=>window.removeEventListener('pagehide',hide);},[active,view,menus]);
 useEffect(()=>()=>{view.clear();menus.reset();},[view,menus]);
 const lower=query.toLocaleLowerCase(),checked=state.rows.filter(row=>view.get(row)),matches=query?checked.filter(row=>{const result=view.get(row)!;return !!(result.event||result.summary)&&!muted(result.event?.pubkey??result.summary!.author)&&bookmarkText(result,muted).toLocaleLowerCase().includes(lower);}):state.rows;
 const maxPage=Math.max(0,Math.ceil(matches.length/15)-1),index=Math.min(page,maxPage),visible=matches.slice(index*15,(index+1)*15);
 useEffect(()=>{controller.page=index;controller.search=query;},[controller,index,query]);
 useEffect(()=>{if(!active||!state.loaded||state.busy)return;let alive=true;const timer=setTimeout(()=>{setScan(true);const rows=query?state.rows:state.rows.slice(index*15,(index+1)*15);void view.scan(rows,query?30:15,muted,()=>{if(alive)refresh();},!!query).catch(()=>{}).finally(()=>{if(alive)setScan(false);});},query?250:0);return ()=>{alive=false;clearTimeout(timer);view.stop();};},[active,view,state.rows,state.loaded,state.busy,index,query,protection]);
 function search(value:string){if(!query&&value){controller.normalPage=index;controller.normalScroll=scrollY;}if(query&&!value){setPage(controller.normalPage);requestAnimationFrame(()=>scrollTo({top:controller.normalScroll,behavior:'instant'}));}else setPage(0);controller.search=value;setQuery(value);}
 function navigateRow(row:typeof state.rows[number],event?:import('../timeline/store').Note){try{const token=bookmarkDestination(row,event);if(!token)throw Error('この参照はNIP-19形式に変換できません。登録解除は利用できます。');open(token);}catch(e){setError(e instanceof Error?e.message:'イベントページへ移動できませんでした。');}}
 async function remove(row:typeof state.rows[number]){setError(undefined);try{notice(await controller.remove(row));menus.closeAll();}catch(e){setError(e instanceof Error?e.message:'解除できませんでした。');}}
 if(!active)return null;
 return <section className="account-panel bookmarks" aria-label="ブックマークリスト"><div className="panel-title"><h2>ブックマークリスト</h2><button type="button" onClick={back}>← 戻る</button></div>
 <div className="settings-field"><div className="repost-settings"><span>ブックマークを非公開で保存する</span><button type="button" className="broadcast-switch" role="switch" aria-label="ブックマークを非公開で保存する" aria-checked={state.privateSave} onClick={()=>controller.setPrivate(!state.privateSave)}><span aria-hidden="true"/></button></div><p className="fine-print">既存のブックマークには適用されません</p></div>
 <input className="settings-input bookmarks__search" type="search" placeholder="ブックマークを検索" aria-label="ブックマークを検索" value={query} onChange={e=>search(e.target.value)}/>
 {state.legacy&&<p role="status">旧kind:30001のブックマークです。読み取り専用で、自動移行・登録解除は行いません。</p>}{state.busy&&<p role="status">リストを確認しています…</p>}{state.notice&&<p className="fine-print" role="status">{state.notice}</p>}{(error||state.error)&&<div className="settings-feedback"><p role="alert">{error??state.error}</p><div className="panel-actions"><button className="button-neutral" type="button" disabled={state.busy} onClick={()=>void controller.load().catch(()=>{})}>再取得</button></div></div>}{state.storageError&&<p role="status">{state.storageError}</p>}
 {query&&<p role="status">{checked.length}/{state.rows.length}件確認{scan?'中…':checked.length<state.rows.length?'（部分的な検索結果）':checked.some(row=>view.get(row)?.error)?'（取得失敗を含みます）':''}</p>}
 {matches.length===0&&!state.busy&&<p>{query?(checked.length<state.rows.length?'未確認の項目が残っています':checked.some(row=>view.get(row)?.error)?'取得できた範囲に一致はありません':'該当するブックマークはありません'):state.loaded?'ブックマークはありません':''}</p>}
 <div className="bookmarks__rows" data-revision={revision}>{visible.map(row=>{const result=view.get(row),event=result?.event;return <SwipeMenuCard key={row.key} id={row.key} controller={menus} customMenu={<button className="button-neutral post-swipe__copy bookmarks__remove" aria-label="登録解除" type="button" disabled={state.busy||state.legacy} onClick={e=>{e.stopPropagation();void remove(row);}}>×</button>}><div className="post-card bookmarks__row" role="link" tabIndex={0} onClick={e=>{if((e.target as Element).closest('button')||e.currentTarget.parentElement?.dataset.swipeIgnoreClick)return;navigateRow(row,event);}} onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget){navigateRow(row,event);}}}>
 <div className="bookmarks__meta">{(event||result?.summary)&&<time dateTime={new Date((event?.created_at??result!.summary!.createdAt)*1000).toISOString()}>{new Date((event?.created_at??result!.summary!.createdAt)*1000).toLocaleString()}</time>}<span>{row.public&&<Scope/>}{row.private&&<Scope private/>}</span></div><p className="bookmarks__preview">{result?bookmarkText(result,muted).replace(/https?:\/\/[^\s<>]+/g,url=>shortenedUrl(url)?.text??url):'読み込み中…'}</p></div></SwipeMenuCard>;})}</div>
 {matches.length>15&&<div className="panel-actions"><button disabled={index===0} onClick={()=>{menus.closeAll();setPage(index-1);}}>前へ</button><span>{index+1}/{maxPage+1}</span><button disabled={index===maxPage} onClick={()=>{menus.closeAll();setPage(index+1);}}>次へ</button></div>}
 {query&&!scan&&!view.capacityReached&&checked.length<state.rows.length&&<button type="button" className="button-neutral" onClick={()=>{setScan(true);void view.scan(state.rows,30,muted,refresh,true).catch(()=>{}).finally(()=>setScan(false));}}>検索を続ける</button>}
 {query&&view.capacityReached&&<p role="status">検索キャッシュの容量上限に達しました。確認できた範囲の結果です。</p>}
 </section>;
}
