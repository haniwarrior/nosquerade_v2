import {AddressStatus,useAddressPage} from './user/addressPage';
import {EmojiSetContext} from './components/EmojiSetBody';
import {RelayPage,type RelayHistory} from './components/RelayPage';
import {RelayContext} from './components/RelayLink';
import type {OpenRelay} from './nostr/relayFeed';
import {HashtagContext} from './components/Hashtag';
import {HashtagPage} from './components/HashtagPage';
import {AroundHistory} from './user/aroundCache';
import {AroundPage} from './components/AroundPage';
import type {AroundQuery} from './nostr/around';
import type {TagQuery} from './user/pageQuery';
import type {PreferenceSync} from './preferenceSync/controller';
import {PreferenceControls} from './components/PreferenceControls';
import {BookmarkList} from './components/BookmarkList';
import {bookmarkTarget} from './bookmarks/data';
import type {BookmarkController} from './bookmarks/controller';
import {repostTarget} from './post/repost';
import {SongFloating} from './components/SongFloating';
import {observeBottomViewport} from './compose/floating';
import {SongNoticeContext} from './components/SongPlayback';
import {watchSongLifecycle} from './song/lifecycle';
import {RatingDatabase,RATING_THRESHOLD,type RatingStorage} from './downrating/database';
import {RatingWarningModal,type RatingWarning} from './components/RatingWarningModal';
import './styles/swipe-menu.css';
import {npub} from './account/nip07';
import {SwipeActionModal} from './components/SwipeActionModal';
import {SwipeActionContext,RatingViewerContext,type SwipeAction} from './swipeMenu/context';
import type {MoveChoice} from './swipeMenu/actions';
import {swipeEventDestination} from './swipeMenu/actions';
import {SwipeMenuCard} from './components/SwipeMenuCard';
import {SwipeMenuController} from './swipeMenu/controller';
import {useSwipeMenuDismiss} from './swipeMenu/dismiss';
import type {MuteUpdateController} from './mute/update';
import {MuteContext,MuteGate} from './mute/context';
import type {MuteStore} from './mute/store';
import {EventPage} from './components/EventPage';
import type {PollComposerController} from './poll/composer';
import './styles/poll.css';
import {PollContext} from './poll/context';
import type {PollController} from './poll/controller';
import {PollResultsModal} from './components/PollResultsModal';
import './styles/feed-tabs.css';
import {mergeEmojis} from './emoji/data';
import type {CustomReaction,ReactionSelection} from './reaction/events';
import {referenceLookup} from './reference/lookup';
import {ReferenceContext} from './reference/context';
import {ZapReceiptContext} from './zap/context';
import type {ZapReceiptStore} from './zap/receiptStore';
import './styles/zap.css';
import {ZapActionContext,ZapModal} from './components/ZapModal';
import type {ZapController} from './zap/controller';
import {ZapContext} from './components/ZapIndicator';
import type {ZapLookup} from './zap/repository';
import {ProfileEditor} from './components/ProfileEditor';
import type {ProfileEditPorts} from './profile/editor';
import './styles/home-about.css';
import {HomeAbout} from './components/HomeAbout';
import {captureReplyAnchor,restoreReplyAnchor,type ReplyAnchor} from './replyFilter/scroll';
import type {FollowController} from './follow/controller';
import {UserPage,type UserPageState,type PageTransportFactory} from './components/UserPage';
import {UserPageContext,useUserRoute} from './user/navigation';
import {restoreTimelinePosition} from './persistence/scroll';
import {ClientInfoContext} from './components/ClientAttribution';
import type {ClientLookup} from './clientInfo/repository';
import {KotatsuContext} from './post/kotatsu';
import './styles/kotatsu.css';
import {EmojiPickerContext} from './reaction/context';
import {EmojiPickerModal} from './components/EmojiPickerModal';
import {useReactionVisibility} from './reaction/visible';
import {RepostContext} from './compose/repostContext';
import {composePlacement,type ComposePlacement} from './compose/placement';
import {ComposeContext} from './compose/context';
import type {ComposeMode} from './compose/target';
import {resolveComposeTarget} from './compose/resolve';
import {trackModalInput} from './detail/focus';
import {ComposerSurface} from './components/Composer';
import type {ComposerController} from './compose/controller';
import {UserInfoContext,type UserInfoOrigin} from './user/context';
import {UserInfoModal} from './components/UserInfoModal';
import type {ProfileReference} from './post/body';
import {MediaContext,type MediaTarget} from './media/context';
import {MediaModal} from './components/MediaModal';
import {ProfileContext} from './components/PostBody';
import type {ProfileInfoLookup,ProfileLookup} from './profile/query';
import './styles/account.css';
import './styles/user-info.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TimelineStore } from './timeline/store';
import { useMemo } from 'react';
import {followTimeline} from './timeline/follow';
import type { AccountController } from './account/controller';
import {AccountHeader, AccountHomeLogin, AccountArea, type AccountPanelKind} from './components/AccountPanel';
import { DetailController } from './detail/controller';
import { PostDetailModal } from './components/PostDetailModal';
import type { Lookup } from './nostr/repository';
import { LookupError } from './nostr/repository';
import type { EventReference } from './post/reply';
import { PostCard } from './components/PostCard';
const noSubscribe=()=>()=>{};
const noAccount=()=>null;
const noMuteSnapshot=()=>undefined;
const unavailable: Lookup=async()=>{throw new LookupError('network');};
import {PullRefresh,type RefreshFeed} from './timeline/PullRefresh';
import {AwardContext,HeldAwards} from './components/AwardCard';
import {encodeEventLink} from './post/eventLink';
export function App({ startFeeds,startup,getAwards,refreshFeed,openRelay,queryAround,queryTag,preferenceSync,bookmarks,ratingStorage,muteUpdate,mutes,getEventPage, pollComposer, polls, store, getEvent=unavailable, getQuote, getProfile, getProfileInfo, getKnownEvent, account, composer, getClientInfo,createUserPageQuery,followController,profileEditPorts,getZap,zapController,zapReceipts }: {startFeeds?:()=>void;startup?:Promise<void>;getAwards?:()=>import('./user/awards').Awards|undefined;refreshFeed?:RefreshFeed;openRelay?:OpenRelay;queryAround?:AroundQuery;queryTag?:TagQuery;preferenceSync?:PreferenceSync;bookmarks?:BookmarkController;ratingStorage?:RatingStorage;muteUpdate?:MuteUpdateController;mutes?:MuteStore;pollComposer?:PollComposerController;polls?:PollController;zapReceipts?:ZapReceiptStore;zapController?:ZapController;getZap?:ZapLookup; profileEditPorts?:ProfileEditPorts;store: TimelineStore;followController?:FollowController;createUserPageQuery?:PageTransportFactory;getClientInfo?:ClientLookup;composer?:ComposerController; getEventPage?:Lookup;getEvent?:Lookup;getQuote?:Lookup;getProfile?:ProfileLookup;getProfileInfo?:ProfileInfoLookup;getKnownEvent?:(id:string)=>import('./timeline/store').Note|undefined; account?:AccountController }) {
  const swipeMenus=useMemo(()=>new SwipeMenuController(()=>{const release=store.holdUpdates();return ()=>{release();const y=document.body.style.position==='fixed'?-parseFloat(document.body.style.top)||0:window.scrollY;store.setAtTop(y<=8);};}),[store]);
  const ratings=useMemo(()=>ratingStorage??new RatingDatabase(),[ratingStorage]);
  useEffect(()=>()=>{if(!ratingStorage&&ratings instanceof RatingDatabase)ratings.close();},[ratings,ratingStorage]);
  const [ratingWarning,setRatingWarning]=useState<RatingWarning>();
  const closeRatingWarning=useCallback(()=>setRatingWarning(undefined),[]);
  useLayoutEffect(()=>()=>ratingWarning?.release(),[ratingWarning]);
  useEffect(()=>{const close=()=>setRatingWarning(undefined);window.addEventListener('pagehide',close);return ()=>window.removeEventListener('pagehide',close);},[]);
  const [swipeAction,setSwipeAction]=useState<SwipeAction>(),[swipeNotice,setSwipeNotice]=useState<string>();
  const [songNoticeSequence,setSongNoticeSequence]=useState(0);
  const songNotice=useCallback((message:string)=>{setSwipeNotice(message);setSongNoticeSequence(n=>n+1);},[]);
  useLayoutEffect(()=>observeBottomViewport(),[]);
  useEffect(()=>watchSongLifecycle({account,mutes}),[account,mutes]);
  const swipeActionCurrent=useRef(swipeAction);swipeActionCurrent.current=swipeAction;
  const openSwipeAction=useCallback((action:SwipeAction)=>{const owner=account?.getSnapshot().pubkey;if(action.mode==='rate'&&(!owner||owner===action.note.pubkey))return;setSwipeNotice(undefined);setSwipeAction(action);},[account]);
  const pendingSwipeMove=useRef<(()=>void)|undefined>(undefined);
  useEffect(()=>()=>pendingSwipeMove.current?.(),[]);
  const closeSwipeAction=useCallback(()=>setSwipeAction(undefined),[]);
  useEffect(()=>{if(!swipeNotice)return;const timer=setTimeout(()=>setSwipeNotice(undefined),3000);return ()=>clearTimeout(timer);},[swipeNotice,songNoticeSequence]);
  const [pageRevision,setPageRevision]=useState(0);
  const pageReady=useCallback(()=>setPageRevision(n=>n+1),[]);
  const [pollResult,setPollResult]=useState<{note:import('./timeline/store').Note;opener:HTMLElement}>();
  const closePoll=useCallback(()=>setPollResult(undefined),[]);
  const pollOpenRef=useRef(false);pollOpenRef.current=!!pollResult;
  const route=useUserRoute();
  const zapState=useSyncExternalStore(zapController?.subscribe??noSubscribe,zapController?.getSnapshot??(()=>undefined),()=>undefined);
  const zapOpener=useRef<HTMLElement|null>(null);const zapAuthor=useRef<string|undefined>(undefined);

  const pageCache=useRef(new Map<string,UserPageState>());
  useEffect(()=>{zapController?.close();},[zapController,route.path]);
  const addressPage=useAddressPage(route.address,route.id,getProfileInfo,createUserPageQuery,route.restorePosition);
  const userKey=route.key??addressPage.ready?.pubkey;
  const viewingPage=!!route.address||!!route.relay||!!route.around||!!route.key||!!route.event||!!route.tag;
  const viewingPageRef=useRef(viewingPage);viewingPageRef.current=viewingPage;
  const kotatsu=useSyncExternalStore(composer?.subscribe??noSubscribe,()=>composer?.getSnapshot().kotatsu??false,()=>false);
  useLayoutEffect(()=>{document.documentElement.dataset.kotatsu=kotatsu?'on':'off';},[kotatsu]);
  useEffect(()=>()=>{delete document.documentElement.dataset.kotatsu;},[]);
  useEffect(trackModalInput,[]);
  const [emoji,setEmoji]=useState<{opener:HTMLElement;select:(emoji:ReactionSelection)=>void;custom?:readonly CustomReaction[];unicodeOnly?:boolean;owner?:string}>();
  const openEmoji=useCallback((opener:HTMLElement,select:(emoji:ReactionSelection)=>void,custom?:readonly CustomReaction[],unicodeOnly=false)=>{store.pause(true);setEmoji({opener,select,unicodeOnly,custom:mergeEmojis(custom??[],composer?.customEmojis?.available()??[]),owner:composer?.getSnapshot().owner});},[composer,store]);
  const closeEmoji=useCallback(()=>setEmoji(undefined),[]);
  const selectEmoji=useCallback((value:ReactionSelection)=>{setEmoji(undefined);if(emoji&&composer?.getSnapshot().owner===emoji.owner)emoji.select(value);},[emoji,composer]);
  const [composeError,setComposeError]=useState<string>();
  const [composeRequest,setComposeRequest]=useState<{sequence:number;opener:HTMLElement;placement:ComposePlacement}>();
  const composeJob=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>composeJob.current?.abort(),[]);
  async function composePost(mode:ComposeMode,event:import('./timeline/store').Note,opener:HTMLElement,articleMode?:import('./article/data').ArticleMode){
    if(!composer||composer.getSnapshot().busy)return;
    const placement=viewingPage?'overlay':composePlacement(opener);
    setComposeError(undefined);composeJob.current?.abort();const job=new AbortController();composeJob.current=job;
    const owner=composer.getSnapshot().owner;
    if(!owner){setComposeError('返信・引用にはログインが必要です。');return;}
    try{
      const target=await resolveComposeTarget(event,getQuote??getEvent,job.signal,mode==='reply'?true:'self');
      if(job.signal.aborted||composer.getSnapshot().owner!==owner||composer.getSnapshot().busy)return;
      composer.setTarget({mode,...target,articleMode:articleMode??(event.kind===16?repostTarget(event)?.articleMode:undefined)});
      setComposeRequest({sequence:Date.now(),opener,placement});
    }catch{if(!job.signal.aborted&&composer.getSnapshot().owner===owner)setComposeError('返信・引用対象を取得できませんでした。もう一度お試しください。');}
  }
  const detailOpener=useRef<HTMLElement|undefined>(undefined);
  const accountState=useSyncExternalStore(account?.subscribe??noSubscribe,account?.getSnapshot??noAccount);
  const network=JSON.stringify([accountState?.pubkey,accountState?.relays,accountState?.relaysReady]);
  const [started,setStarted]=useState(!startup);
  useEffect(()=>{void startup?.then(()=>setStarted(true));},[startup]);
  const aroundHistory=useMemo(()=>new AroundHistory(),[network,accountState?.yaminabe]);
  const waitingForRelays=accountState?.relayMode==='nip65'&&!accountState.server.event&&['idle','loading'].includes(accountState.server.status);
  const parked=useMemo(()=>new Map<string,()=>void>(),[aroundHistory]);
  useLayoutEffect(()=>route.around?store.holdUpdates():undefined,[store,route.path]);
  const relayCache=useMemo<RelayHistory>(()=>new Map(),[accountState?.pubkey]);
  const tagCache=useMemo(()=>new Map<string,UserPageState>(),[network]);
  const awardStore=getAwards?.();
  const awardRevision=useSyncExternalStore(awardStore?.subscribe??noSubscribe,awardStore?.snapshot??(()=>0),()=>0);
  const outstanding=awardStore?.next;
  useEffect(()=>{
   if(awardStore?.notice){songNotice(awardStore.notice);awardStore.notice='';}
   if(awardStore?.published){
    const current=pageCache.current.get(awardStore.owner);
    if(current)pageCache.current.set(awardStore.owner,{...current,badges:undefined});
    awardStore.published='';
   }
  },[awardStore,awardRevision,songNotice]);
  const muteState=useSyncExternalStore(mutes?.subscribe??noSubscribe,mutes?.getSnapshot??noMuteSnapshot,mutes?.getSnapshot??noMuteSnapshot);
  const muteContext=useMemo(()=>mutes?{store:mutes,viewer:accountState?.pubkey,update:muteUpdate}:undefined,[mutes,muteUpdate,accountState?.pubkey]);
  useEffect(()=>{if(mutes&&zapAuthor.current&&mutes.display(zapAuthor.current,accountState?.pubkey??null)!=='show')zapController?.close();},[mutes,muteState,accountState?.pubkey,zapController]);
  useLayoutEffect(()=>{if(!mutes)return;const sync=()=>store.setMuteFilter(accountState?.pubkey,key=>mutes.display(key,accountState?.pubkey??null)==='show');const off=mutes.subscribe(sync);sync();return ()=>{off();store.setMuteFilter(undefined);};},[mutes,store,accountState?.pubkey]);

  const feed=accountState?.yaminabe?undefined:accountState?followTimeline(accountState):undefined;
  const [users,setUsers]=useState<readonly ProfileReference[]>();
  const userOpener=useRef<HTMLElement|null>(null),userKeyboard=useRef(true),userOrigin=useRef<UserInfoOrigin>('mention');
  const openUsers=useCallback((references:readonly ProfileReference[],opener:HTMLElement,keyboard=true,origin:UserInfoOrigin='mention')=>{userOrigin.current=origin;userKeyboard.current=keyboard;store.pause(true);userOpener.current=opener;setMedia(undefined);setUsers(references);},[store]);
  const closeUsers=useCallback(()=>setUsers(undefined),[]);
  const [media,setMedia]=useState<MediaTarget>();
  const mediaOpener=useRef<HTMLElement|null>(null);
  const openMedia=useCallback((target:MediaTarget,opener:HTMLElement)=>{store.pause(true);mediaOpener.current=opener;setUsers(undefined);setMedia(target);},[store]);
  const holdMedia=useCallback(()=>store.pause(true),[store]);
  const closeMedia=useCallback(()=>setMedia(undefined),[]);
  const [panel,setPanel]=useState<AccountPanelKind>();
  useEffect(()=>{
    if(panel||!route.around?.id||!queryAround||started&&!accountState?.pubkey&&!accountState?.busy)startFeeds?.();
  },[panel,route.around?.id,queryAround,started,accountState?.pubkey,accountState?.busy,startFeeds]);
  // Keep the feed mounted and buffer incoming notes while another screen is visible.
  const timelineScroll=useRef(0),muteScroll=useRef(0);
  function navigate(next:AccountPanelKind) {
    if(panel==='mutes')muteScroll.current=window.scrollY;if(panel==='bookmarks'&&bookmarks)bookmarks.scroll=window.scrollY;
    setPollResult(undefined);zapController?.close();
    if(!panel&&!viewingPage&&next){timelineScroll.current=window.scrollY;replyAnchor.current=captureReplyAnchor();}
    if(next&&viewingPage&&!panel)route.savePosition();
    if(next) store.pause(true);
    history.replaceState({...history.state,nosqueradePanel:next},'');
    setPanel(next);
  }
  useLayoutEffect(()=>{
    if(panel||viewingPage){store.pause(true);if(viewingPage&&!panel){if(route.around)return;const frame=route.restorePosition();return ()=>cancelAnimationFrame(frame);}window.scrollTo({top:panel==='mutes'?muteScroll.current:panel==='bookmarks'?bookmarks?.scroll??0:0,behavior:'instant'});}
    else {store.setAtTop(false);store.pause(true);window.scrollTo({top:timelineScroll.current,behavior:'instant'});let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{store.setAtTop(window.scrollY<=8);store.pause(false);});});return ()=>cancelAnimationFrame(frame);}
  },[panel,store,viewingPage,route.path]);
  const header=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{const el=header.current;if(!el)return;const update=()=>document.documentElement.style.setProperty('--header-height',`${el.getBoundingClientRect().height+8}px`);update();const observer=new ResizeObserver(update);observer.observe(el);return ()=>observer.disconnect();},[]);
  const refsLookup=useMemo(()=>referenceLookup(getQuote??getEvent),[getQuote,getEvent]);
  const detail=useMemo(()=>new DetailController(getEvent,refsLookup),[getEvent,refsLookup]);
  useEffect(()=>{const pop=()=>{setPollResult(undefined);zapController?.close();setPanel(history.state?.nosqueradePanel);setUsers(undefined);setMedia(undefined);detail.close();};window.addEventListener('popstate',pop);return ()=>window.removeEventListener('popstate',pop);},[detail,zapController]);
  useEffect(()=>{if(route.edit&&accountState?.pubkey!==route.key)route.home();},[route.edit,route.key,accountState?.pubkey]);
  useEffect(()=>{
    const resume=parked.get(route.id);
    if(!resume)return;
    let frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{
     parked.delete(route.id);resume();
    });});
    return ()=>cancelAnimationFrame(frame);
  },[route.id,parked]);
  const detailState=useSyncExternalStore(detail.subscribe,detail.getSnapshot);
  const openUserPage=(key:string,tag:boolean|"relay"=false)=>{if(panel==='mutes')muteScroll.current=window.scrollY;if(panel==='bookmarks'&&bookmarks)bookmarks.scroll=window.scrollY;setPollResult(undefined);zapController?.close();if(!viewingPage&&!panel)timelineScroll.current=document.body.style.position==='fixed'?-parseFloat(document.body.style.top)||0:scrollY;setUsers(undefined);setPanel(undefined);detail.close();setMedia(undefined);store.pause(true);if(tag==='relay')route.openRelay(key);else if(tag)route.openTag(key);else route.open(key);};
  const rateSwipe=async(color:'yellow'|'red')=>{
    const action=swipeAction,owner=account?.getSnapshot().pubkey;if(!action||action.mode!=='rate'||!owner||owner===action.note.pubkey)throw Error('この投稿は評価できません。');
    const result=color==='yellow'?await ratings.yellow(owner,action.note.pubkey,action.note.id):undefined;
    if(account?.getSnapshot().pubkey!==owner||swipeActionCurrent.current!==action)throw Error('操作を中止しました。');
    if(color==='red'||result&&result.count>=RATING_THRESHOLD){const release=action.controller.retain();setRatingWarning({owner,target:action.note.pubkey,action,release});}
    else if(result)setSwipeNotice(result.duplicate?'この投稿には既にイエローカードを出しています':`イエローカードを出しました（${result.count}/${RATING_THRESHOLD}）`);
  };
  const moveSwipe=(choice:MoveChoice)=>{
    if(!swipeAction)return;const {note,controller}=swipeAction,menu=controller.active;
    const token=choice==='author'?npub(note.pubkey):choice==='around'?'':swipeEventDestination(note);
    const navigate=()=>{pendingSwipeMove.current=undefined;if(choice==='author')openUserPage(note.pubkey);else{if(!viewingPage&&!panel)timelineScroll.current=document.body.style.position==='fixed'?-parseFloat(document.body.style.top)||0:scrollY;setPollResult(undefined);zapController?.close();setUsers(undefined);setPanel(undefined);setMedia(undefined);
      if(choice==='around'){
       if(!account?.getSnapshot().pubkey)return;
       if(!viewingPage&&!panel)replyAnchor.current=captureReplyAnchor();
       const resume=detail.park();
       if(resume){parked.set(route.id,resume);while(parked.size>3)parked.delete(parked.keys().next().value!);}
       store.pause(true);
       const id=route.openAround(note.id);
       if(id)aroundHistory.add(id,note);
      }else{detail.close();store.pause(true);route.openEvent(token);}}};
    pendingSwipeMove.current?.();
    if(menu){pendingSwipeMove.current=controller.afterClosed(menu,navigate);controller.closeAll();closeSwipeAction();}else{closeSwipeAction();navigate();}
  };
  const releaseMedia=useCallback(()=>{store.setAtTop(window.scrollY<=8);store.pause(detail.getSnapshot().open||!!panel||viewingPageRef.current||pollOpenRef.current);store.setAtTop(window.scrollY<=8);},[store,detail,panel]);
  useEffect(()=>()=>detail.close(),[detail]);
  useEffect(()=>{if(!account)return;let previous=account.getSnapshot().pubkey;return account.subscribe(()=>{const key=account.getSnapshot().pubkey;if(key!==previous){previous=key;setPollResult(undefined);timelineScroll.current=0;muteScroll.current=0;composeJob.current?.abort();detail.close();setMedia(undefined);setUsers(undefined);setEmoji(undefined);setComposeError(undefined);setComposeRequest(undefined);setPanel(undefined);}});},[account,detail]);
  function openReply(reference:EventReference,origin:string,opener?:HTMLElement) {
    detailOpener.current=opener;
    store.pause(true);detail.open(reference,origin);
  }
  const [homeTab,setHomeTab]=useState<'home'|'inbox'>('home'),homeTabRef=useRef<'home'|'inbox'>('home'),switchingTab=useRef(false);
  const tabPositions=useRef({home:{y:0,anchors:[] as ReplyAnchor[]},inbox:{y:0,anchors:[] as ReplyAnchor[]}});
  function changeHomeTab(next:'home'|'inbox'){
    if(next===homeTabRef.current)return;
    tabPositions.current[homeTabRef.current]={y:scrollY,anchors:captureReplyAnchor()};switchingTab.current=true;store.pause(true);homeTabRef.current=next;store.setFeedTab(next);replyAnchor.current=[];timelineScroll.current=tabPositions.current[next].y;setHomeTab(next);
  }
  const replyAnchor=useRef<ReplyAnchor[]>([]),lastProjection=useRef(store.getSnapshot().visibleNotes);
  const subscribeHome=useCallback((notify:()=>void)=>store.subscribe(()=>{const snapshot=store.getSnapshot(),next=homeTabRef.current==='inbox'?snapshot.inboxNotes:snapshot.visibleNotes;if(!switchingTab.current&&next!==lastProjection.current){const anchor=captureReplyAnchor();if(anchor.length)replyAnchor.current=anchor;lastProjection.current=next;}notify();}),[store]);
  const {notes, inboxNotes, inboxPendingCount, visibleNotes, visiblePendingCount, pendingCount, relays, owner:timelineOwner, revision, restoration, timelineReports, reactionReports} = useSyncExternalStore(subscribeHome, store.getSnapshot);
  const homeNotes=homeTab==='inbox'?inboxNotes??[]:visibleNotes??notes,homePending=homeTab==='inbox'?inboxPendingCount??0:visiblePendingCount??pendingCount;
  useLayoutEffect(()=>{
    tabPositions.current.home={y:0,anchors:[]};
    if(homeTabRef.current==='home'){timelineScroll.current=0;replyAnchor.current=[];}
  },[accountState?.yaminabe]);
  const active=(!feed||!!accountState?.pubkey)&&(timelineOwner===undefined||timelineOwner===accountState?.pubkey);
  useReactionVisibility(composer,useMemo(()=>({notes:homeNotes,detail:detailState.note?.id,referenceItems:detailState.list?.items,open:detailState.open,panel,page:route.path,pageRevision,owner:accountState?.pubkey}),[homeNotes,detailState.note?.id,detailState.list?.items,detailState.open,panel,route.path,pageRevision,accountState?.pubkey]),accountState?.relaysReady!==false);
  useLayoutEffect(()=>{
    timelineScroll.current=0;homeTabRef.current='home';setHomeTab('home');switchingTab.current=false;tabPositions.current={home:{y:0,anchors:[]},inbox:{y:0,anchors:[]}};
    if(!panel&&!viewingPage&&!detail.getSnapshot().open&&!media&&!users){window.scrollTo({top:0,behavior:'instant'});store.setAtTop(true);}
  },[revision,store]);
  useLayoutEffect(()=>{
    if(!restoration||viewingPage)return;
    return restoreTimelinePosition(restoration.position,()=>{timelineScroll.current=window.scrollY;store.finishRestore();});
  },[restoration,store,viewingPage]);
  useLayoutEffect(()=>{if(!panel&&!viewingPage&&!detailState.open){const anchors=replyAnchor.current;return restoreReplyAnchor(anchors,()=>{if(replyAnchor.current===anchors)replyAnchor.current=[];});}},[homeNotes,panel,viewingPage,detailState.open]);
  useLayoutEffect(()=>{
    if(!switchingTab.current)return;const saved=tabPositions.current[homeTab];window.scrollTo({top:saved.y,behavior:'instant'});
    return restoreReplyAnchor(saved.anchors,()=>{if(homeTabRef.current!==homeTab)return;switchingTab.current=false;replyAnchor.current=[];store.pause(false);store.setAtTop(scrollY<=8);});
  },[homeTab,store]);
  useLayoutEffect(()=>{homeTabRef.current='home';setHomeTab('home');switchingTab.current=false;tabPositions.current={home:{y:0,anchors:[]},inbox:{y:0,anchors:[]}};store.setFeedTab('home');},[accountState?.pubkey,store]);
  useLayoutEffect(()=>{setSwipeAction(undefined);setRatingWarning(undefined);pendingSwipeMove.current?.();pendingSwipeMove.current=undefined;},[route.path,panel,accountState?.pubkey,detailState.pageKey,detailState.list?.key,detailState.open,homeTab]);
  const tabsVisible=!!accountState?.pubkey&&!panel&&!viewingPage;
  useLayoutEffect(()=>{document.documentElement.style.setProperty('--home-tabs-space',tabsVisible?'56px':'0px');return ()=>{document.documentElement.style.removeProperty('--home-tabs-space');};},[tabsVisible]);
  const failed = (relays.length > 0 && relays.every(r => r.closed || ['error', 'rejected', 'terminated'].includes(r.state))) || (timelineReports.length>0&&timelineReports.every(r=>r.totalAuthors?r.failedAuthors>=r.totalAuthors:!!r.error));
  useEffect(() => {
    const scroll = () => {if(!panel&&!viewingPage&&!switchingTab.current)store.setAtTop(window.scrollY <= 8);};
    scroll();
    window.addEventListener('scroll', scroll, {passive: true});
    return () => window.removeEventListener('scroll', scroll);
  }, [store,panel,viewingPage,homeTab]);
  useSwipeMenuDismiss(swipeMenus,active&&!panel&&!viewingPage&&!detailState.open&&!users&&!media&&!emoji&&!pollResult,JSON.stringify([accountState?.pubkey,homeTab,panel,route.path,revision]));
  function reveal() {
    if(swipeMenus.busy())return;
    window.scrollTo({top: 0, behavior: 'instant'});
    store.revealPending();
  }
  const pageCard:Omit<import('react').ComponentProps<typeof PostCard>,'note'>={viewer:accountState?.pubkey,getKnownEvent,getQuote,profileLookup:getProfileInfo,onReply:openReply,onQuote:(r,o,el)=>{detailOpener.current=el;detail.open(r,o,'quote');},onRepost:(r,o,el)=>{detailOpener.current=el;detail.open(r,o,'repost');},onReaction:(r,o,el)=>{detailOpener.current=el;detail.open(r,o,'reaction');},prefetchAuthor:true,quoteEnabled:!detailState.open&&!users&&!media&&!emoji};
  return <AwardContext.Provider value={{store:awardStore,lookup:getProfileInfo,revision:awardRevision,onAcquire:holdMedia,onRelease:releaseMedia}}><SongNoticeContext.Provider value={songNotice}><RatingViewerContext.Provider value={accountState?.pubkey}><SwipeActionContext.Provider value={openSwipeAction}><MuteContext.Provider value={muteContext}><PollContext.Provider value={polls?{controller:polls,viewer:accountState?.pubkey,open:(note,opener)=>{store.pause(true);setPollResult({note,opener});}}:undefined}><ReferenceContext.Provider value={{lookup:refsLookup,openEvent:(reference,origin,opener)=>{if(!detail.getSnapshot().open){detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'reference');}else detail.follow(reference,'reference');},open:(references,origin,opener)=>{if(!detail.getSnapshot().open)detailOpener.current=opener;store.pause(true);detail.openReferences(references,origin);}}}><ZapReceiptContext.Provider value={zapReceipts}><ZapActionContext.Provider value={zapController?{controller:zapController,open:(target,info,custom,opener)=>{if(zapController.start(target,info,custom)){zapAuthor.current=target.pubkey;zapOpener.current=opener;}}}:undefined}><RelayContext.Provider value={url=>openUserPage(url,'relay')}><HashtagContext.Provider value={key=>openUserPage(key,true)}><UserPageContext.Provider value={openUserPage}><ZapContext.Provider value={getZap}><ClientInfoContext.Provider value={getClientInfo}><KotatsuContext.Provider value={kotatsu}><div aria-hidden="true" className={`kotatsu-background${kotatsu?' is-active':''}`}/><EmojiSetContext.Provider value={composer?.customEmojis}><EmojiPickerContext.Provider value={openEmoji}><RepostContext.Provider value={composer?{controller:composer,lookup:getQuote??getEvent,before:()=>{composeJob.current?.abort();setComposeError(undefined);}}:undefined}><ComposeContext.Provider value={composer?composePost:undefined}><ProfileContext.Provider value={getProfile}><MediaContext.Provider value={openMedia}><UserInfoContext.Provider value={openUsers}>
    <header ref={header} className="topbar"><a className="brand" href="/" onClick={e=>{e.preventDefault();setPanel(undefined);route.home();}}>nosquerade</a>
      {account&&<AccountHeader controller={account} openPanel={navigate}/>}
    </header>
    <main className={tabsVisible?'home-with-tabs':undefined}>
      {panel==='held'&&awardStore&&<HeldAwards store={awardStore} back={()=>navigate('home')}/>}
      {bookmarks&&<BookmarkList controller={bookmarks} lookup={refsLookup} active={panel==='bookmarks'} back={()=>navigate('home')} notice={songNotice} open={token=>{if(bookmarks)bookmarks.scroll=scrollY;setPanel(undefined);route.openEvent(token);}}/>}
      {account&&<AccountArea hasHeld={!!awardStore?.pending.length} syncControls={preferenceSync&&accountState?.pubkey?<PreferenceControls key={accountState.pubkey} sync={preferenceSync} notice={songNotice}/>:null} profileLookup={getProfileInfo} composer={composer} controller={account} panel={panel} openPanel={navigate} close={()=>navigate(undefined)} connections={relays} reports={timelineReports} reactionReports={reactionReports}/>}
      {refreshFeed&&tabsVisible&&active&&!accountState?.busy&&!detailState.open&&!media&&!users&&!emoji&&!pollResult&&
        (homeTab==='inbox'||!accountState?.yaminabe&&feed?.status==='ready')&&
        <PullRefresh key={homeTab+revision} scope={homeTab} refresh={async()=>{
          if(switchingTab.current||swipeMenus.busy()||store.isRestoring())return;
          const result=await refreshFeed(homeTab,()=>{
            tabPositions.current[homeTab]={y:0,anchors:[]};
            if(homeTabRef.current===homeTab){replyAnchor.current=[];timelineScroll.current=0;}
          }).catch(()=>false);
          if(store.getSnapshot().revision===revision&&result===false)songNotice('タイムラインの更新に失敗しました');
        }}/>}
      {composer&&<ComposerSurface followKeys={accountState?.follow.keys} profileLookup={getProfileInfo} pollComposer={pollComposer} inlineHidden={viewingPage||!!panel} request={composeRequest} controller={composer} header={header} blocked={!!ratingWarning||!!swipeAction||viewingPage||!!panel||detailState.open||!!users||!!media||!!emoji||!!pollResult} onAcquire={holdMedia} onRelease={releaseMedia}/>}
      {composeError&&!detailState.open&&<p role="alert" className="composer__error">{composeError}</p>}
      {(userKey||route.address)&&!panel&&!route.edit&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div>{userKey?<UserPage resolvedQuery={addressPage.ready?.query} onEdit={accountState?.pubkey===userKey&&profileEditPorts?()=>route.openEditor(userKey!):undefined} followController={followController} onAcquire={holdMedia} onRelease={releaseMedia} key={userKey} pubkey={userKey} cache={pageCache.current} profileLookup={getProfileInfo} seed={notes} createQuery={createUserPageQuery} card={{viewer:accountState?.pubkey,getKnownEvent,getQuote,profileLookup:getProfileInfo,onReply:openReply,onQuote:(r,o,el)=>{detailOpener.current=el;detail.open(r,o,'quote');},onRepost:(r,o,el)=>{detailOpener.current=el;detail.open(r,o,'repost');},prefetchAuthor:true,quoteEnabled:true}}/>:<AddressStatus page={addressPage} open={route.open}/>}</>}
      {route.relay&&!panel&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div>
       {route.relay.url&&openRelay?<RelayPage key={(accountState?.pubkey??'')+route.id} url={route.relay.url} id={route.id} cache={relayCache} open={openRelay} onResolved={pageReady} blocked={!!(detailState.open||users||media||emoji||pollResult||swipeAction)} card={pageCard}/>:<p role="alert" className="empty">不正または対応対象外のリレーURLです。</p>}</>}
      {route.around&&!panel&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div><h2 className="post-card hashtag-title">前後のタイムライン</h2>
       {!route.around.id?<p className="empty" role="alert">前後のタイムラインのURLが正しくありません。</p>
        :!started||(!accountState?.pubkey&&accountState?.busy)||accountState?.pubkey&&(accountState.relaysReady===false||waitingForRelays)?<p className="empty" role="status">読み込み中…</p>
        :!accountState?.pubkey||!queryAround?<p className="empty">ログインが必要です。</p>
        :<AroundPage key={JSON.stringify([route.id,route.around.id,network,accountState.yaminabe])}
          startFeeds={startFeeds} anchorId={route.around.id} lookup={getEventPage??getEvent} waiting={feed?.status==='loading'}
          id={route.id} cache={aroundHistory} query={queryAround} onResolved={pageReady} card={pageCard}/>}</>}
      {route.tag&&queryTag&&!panel&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div><HashtagPage key={network+route.tag} tag={route.tag} cache={tagCache} query={queryTag} onResolved={pageReady} card={pageCard}/></>}
      {route.event&&!panel&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div><EventPage route={route.event} lookup={getEventPage??getEvent} onResolved={pageReady} restorePosition={route.restorePosition} network={network} card={pageCard}/></>}
      {route.edit&&route.key&&!panel&&account&&accountState?.pubkey===route.key&&profileEditPorts&&<><div className="panel-title page-navigation"><button onClick={route.back}>← 戻る</button></div><ProfileEditor key={route.key} owner={route.key} account={account} ports={profileEditPorts} onSaved={route.back} onCancel={route.back}/></>}
      <div data-home-stream hidden={!!panel||viewingPage}>
      <div className="new-posts" aria-live="polite">{active && homePending > 0 &&
        <button className="new-posts__button" onClick={reveal}>新着 {homePending}件を表示</button>}</div>
      {homeTab==='home'&&feed&&feed.status!=='guest'&&feed.status!=='ready'&&notes.length===0&&<p className="empty" role="status">{feed.status==='loading'?'フォローリストを確認しています…':feed.status==='missing'?'確認したリレーにフォローリストは未登録です。設定のフォローリストから再読み込みできます。':feed.status==='empty'?'フォローは0人です。フォロー投稿は購読しません。':feed.message??'フォローリストを取得できませんでした。設定のフォローリストから再読み込みしてください。'}</p>}
      {account&&!panel&&!viewingPage&&<><AccountHomeLogin controller={account}/>{!accountState?.pubkey&&<HomeAbout lookup={getProfileInfo}/>}</>}
      {active&&(homeTab==='inbox'||notes.length>0||!feed||feed.status==='ready')&&homeNotes.length===0&&<p className="empty">{homeTab==='inbox'?'自分宛ての投稿はありません。':notes.length>0?'現在の表示条件に合う投稿はありません。':!relays.length?'readリレーが0件です。設定で受信先を指定してください。':failed?'投稿を取得できませんでした。':accountState?.yaminabe?'投稿を待っています…':'フォロー対象の投稿を待っています…'}</p>}
      <section id="home-feed" data-feed={homeTab} aria-label="タイムライン">{active && homeNotes.map(note => <SwipeMenuCard key={note.id} id={note.id} note={note} controller={swipeMenus}><PostCard note={note} viewer={accountState?.pubkey} getKnownEvent={getKnownEvent??store.findEvent} onReply={openReply} onReaction={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'reaction');}} onQuote={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'quote');}} onRepost={(reference,origin,opener)=>{detailOpener.current=opener;store.pause(true);detail.open(reference,origin,'repost');}} getQuote={getQuote} profileLookup={getProfileInfo} prefetchAuthor={!viewingPage&&!panel&&!detailState.open&&!users&&!media&&!emoji&&accountState?.relaysReady!==false} quoteEnabled={!viewingPage&&!panel&&!detailState.open&&accountState?.relaysReady!==false}/></SwipeMenuCard>)}</section>
      </div>
    </main>
    <SongFloating/>
    {tabsVisible&&<nav className="feed-tabs" aria-label="ホームの表示"><div role="tablist" aria-label="タイムラインの種類"><button type="button" role="tab" aria-label="タイムライン" aria-controls="home-feed" aria-selected={homeTab==='home'} onClick={()=>changeHomeTab('home')}><span aria-hidden="true">☷</span></button><button type="button" role="tab" aria-label="自分宛て" aria-controls="home-feed" aria-selected={homeTab==='inbox'} onClick={()=>changeHomeTab('inbox')}><span aria-hidden="true">@</span></button></div></nav>}
    <PostDetailModal notice={swipeNotice} prefetchEnabled={accountState?.relaysReady!==false} operationError={composeError} opener={detailOpener.current} controller={detail} store={store} getQuote={getQuote} viewer={accountState?.pubkey} getKnownEvent={getKnownEvent??store.findEvent}/>
    {pollResult&&polls&&<MuteGate pubkey={pollResult.note.pubkey} fallback={null}><PollResultsModal note={pollResult.note} opener={pollResult.opener} controller={polls} onClose={closePoll} onAcquire={holdMedia} onRelease={releaseMedia}/></MuteGate>}
    {emoji&&<EmojiPickerModal unicodeOnly={emoji.unicodeOnly} custom={emoji.custom} opener={emoji.opener} onSelect={selectEmoji} onClose={closeEmoji} onAcquire={holdMedia} onRelease={releaseMedia}/>}
    {media&&<MuteGate pubkey={media.author} fallback={null}><MediaModal key={`${media.kind}:${media.url}`} target={media} opener={mediaOpener.current} onClose={closeMedia} onAcquire={holdMedia} onRelease={releaseMedia}/></MuteGate>}
    {users&&<UserInfoModal references={users} origin={userOrigin.current} keyboard={userKeyboard.current} lookup={getProfileInfo} opener={userOpener.current} onClose={closeUsers} onAcquire={holdMedia} onRelease={releaseMedia}/>}
    {zapController&&zapState?.phase!=='idle'&&zapOpener.current&&<ZapModal controller={zapController} opener={zapOpener.current} onAcquire={holdMedia} onRelease={releaseMedia}/>}
    {swipeAction&&<SwipeActionModal around={!!accountState?.pubkey&&!!queryAround} onBookmark={()=>{if(!bookmarks||!swipeAction)throw Error('ログインが必要です。');return bookmarks.add(bookmarkTarget(swipeAction.note,swipeAction.fixed));}} action={swipeAction} onClose={()=>{if(swipeAction.mode==='bookmark')bookmarks?.cancel();closeSwipeAction();}} onMove={moveSwipe} onCopied={setSwipeNotice} onRate={rateSwipe}/>}
    {ratingWarning&&account&&<RatingWarningModal warning={ratingWarning} lookup={getProfileInfo} account={account} follow={followController} mute={muteUpdate} mutes={mutes} storage={ratings} onClose={closeRatingWarning} onNotice={setSwipeNotice}/>}
    {tabsVisible&&outstanding&&!swipeNotice&&!detailState.open&&!users&&!media&&!emoji&&!pollResult&&!swipeAction&&
     <button className="swipe-action-notice award-notice" onClick={()=>{timelineScroll.current=scrollY;route.openEvent(encodeEventLink(outstanding));}}>受け取っていないバッジがあります</button>}
    {swipeNotice&&!detailState.open&&<div className="swipe-action-notice" role="status">{swipeNotice}</div>}
  </UserInfoContext.Provider></MediaContext.Provider></ProfileContext.Provider></ComposeContext.Provider></RepostContext.Provider></EmojiPickerContext.Provider></EmojiSetContext.Provider></KotatsuContext.Provider></ClientInfoContext.Provider></ZapContext.Provider></UserPageContext.Provider></HashtagContext.Provider></RelayContext.Provider></ZapActionContext.Provider></ZapReceiptContext.Provider></ReferenceContext.Provider></PollContext.Provider></MuteContext.Provider></SwipeActionContext.Provider></RatingViewerContext.Provider></SongNoticeContext.Provider></AwardContext.Provider>;
}
