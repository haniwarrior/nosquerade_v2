import {PostBody} from '../src/components/PostBody';
import ArticleBody from '../src/article/ArticleBody';
import {createRoot} from 'react-dom/client';
import {fixture} from './preference-fixture';
import {PostDetailModal} from '../src/components/PostDetailModal';
import {DetailController} from '../src/detail/controller';
import {EventPage} from '../src/components/EventPage';
import {TimelineStore} from '../src/timeline/store';
import {QuotePreview} from '../src/components/QuotePreview';
import {ReactionBody} from '../src/components/ReactionBody';
import {CustomEmojiSettings} from '../src/components/CustomEmojiSettings';
import '../src/styles/tokens.css';
import '../src/styles/base.css';
import '../src/styles/layout.css';
import '../src/styles/post-card.css';
import '../src/styles/kotatsu.css';
import '../src/styles/custom-emoji.css';
if(location.search.includes('warm'))document.documentElement.dataset.kotatsu='on';
const f=await fixture();
const tags=['wide','tall','small','broken'].map(code=>['emoji',code,'https://emoji.example/'+code+'.png']);
f.events.set(10030,await f.signer.signEvent({kind:10030,created_at:10,tags,content:''}));
await f.emoji.load();
const start=f.calls.length;
const note=await f.signer.signEvent({kind:7,created_at:20,content:':outside:',
 tags:[['e','a'.repeat(64)],['p',f.owner],['k','1'],['emoji','outside','https://emoji.example/small.png']]});
const body=await f.signer.signEvent({kind:1,created_at:21,content:'先頭 👩🏽‍💻 :strip: 末尾 ❤️ #tag',tags:[['emoji','strip','https://emoji.example/strip.png']]});
const lookup=async()=>note,controller=new DetailController(lookup);
const root=document.getElementById('root')!;
root.addEventListener('click',e=>{
 if((e.target as Element).closest('[data-emoji-preview]'))root.dataset.clicked='yes';
},false);
createRoot(root).render(<>
 <EventPage route={{token:note.id,reference:{id:note.id,relayHints:[]}}} lookup={lookup} card={{}} restorePosition={()=>0}/>
 <QuotePreview enabled known={note} reference={{id:note.id}}/>
 <button onClick={()=>controller.open({id:note.id},note.id,'reference')}>詳細</button>
 <PostDetailModal store={new TimelineStore(0,[])} controller={controller}/>
 <div id="values">{['+','','-','👩🏽‍💻','plain'].map((content,i)=><ReactionBody key={i} note={{...note,content}}/>)}</div>
 <div id="body"><PostBody note={body}/></div>
 <div id="comment"><PostBody note={{...body,kind:1111}}/></div>
 <div id="article"><ArticleBody note={{...body,kind:30023,content:body.content+' '+String.fromCharCode(96)+'🎉'+String.fromCharCode(96)}}/></div>
 <div id="long"><PostBody note={{...body,content:'👋 '+('前後の文章 '.repeat(500))+' 👩🏽‍💻'}}/></div>
 <CustomEmojiSettings store={f.emoji}/>
 <button onClick={()=>root.dataset.calls=String(f.calls.length-start)}>通信確認</button>
</>);
