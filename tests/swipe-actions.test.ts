import test from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {seckeySigner} from '@rx-nostr/crypto';
import {swipeCopyValue} from '../src/swipeMenu/actions';
import {decodeEventLink} from '../src/post/eventLink';
const signer=seckeySigner('1'.repeat(64));
test('swipe copies outer signed event as npub, fixed ID+kind nevent and pretty original JSON',async()=>{
 const inner=await signer.signEvent({kind:1,created_at:1,tags:[],content:'original'}),outer=await signer.signEvent({kind:6,created_at:2,tags:[['e',inner.id]],content:JSON.stringify(inner)});
 const pub=swipeCopyValue(outer,'author'),decoded=bech32.decode(pub as `npub1${string}`);assert.equal(decoded.prefix,'npub');assert.equal(Buffer.from(bech32.fromWords(decoded.words)).toString('hex'),outer.pubkey);
 const encoded=swipeCopyValue(outer,'event');assert.ok(encoded.startsWith('nevent1'));assert.deepEqual(decodeEventLink(encoded),{id:outer.id,kindHint:6,relayHints:[]});assert.ok(!encoded.startsWith('nostr:'));
 const json=swipeCopyValue(outer,'json');assert.deepEqual(JSON.parse(json),outer);assert.match(json,/\n  "id":/);const extended={...outer,extra:'retained original field'};assert.equal(JSON.parse(swipeCopyValue(extended,'json')).extra,'retained original field');assert.equal(outer.content,JSON.stringify(inner));assert.equal(JSON.parse(json).id,outer.id);
});
test('swipe encoding failures are not silently replaced with hex',async()=>{const event=await signer.signEvent({kind:1111,created_at:1,tags:[],content:'text'});assert.throws(()=>swipeCopyValue({...event,pubkey:'bad'},'author'));assert.throws(()=>swipeCopyValue({...event,id:'bad'},'event'));for(const kind of [1,1111,30023])assert.equal(decodeEventLink(swipeCopyValue({...event,kind},'event'))?.kindHint,kind);});
