import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replyTarget} from '../src/post/reply';
import {safeRelayHint} from '../src/nostr/relayHint';
const a='a'.repeat(64), b='b'.repeat(64), c='c'.repeat(64);
const target=(tags:unknown,content='')=>replyTarget({kind:1,tags,content});
test('NIP-10 reply > root, direct-root and positional legacy',()=>{
  assert.deepEqual(target([['e',a,'','root'],['e',b,'wss://relay.example','reply']]),{id:b,relayHint:'wss://relay.example'});
  assert.deepEqual(target([['e',a,'','root']]),{id:a});
  assert.equal(target([['e',a]])?.id,a);
  assert.equal(target([['e',a],['e',c],['e',b]])?.id,b);
});
test('quotes, mentions, malformed and ambiguous parents do not guess',()=>{
  for(const tags of [[],[['q',a]],[['p',a]],[['e',a,'','mention']],[['e',a],['q',a]],
    [['e',a,'','reply'],['e',b,'','reply']],[['e',a,'','root'],['e',b,'','root']],
    [['e','bad','','reply'],['e',a,'','root']],[['e',a],['e','broken']],[['e']],null,[null]]) assert.equal(target(tags),undefined);
  assert.equal(target([['e',a]],'言及 #[0]'),undefined);
  assert.equal(replyTarget({kind:6,tags:[['e',a]]}),undefined);
});
test('hint validation rejects insecure, local, numeric, credentials and malformed hosts',()=>{
  for(const input of ['ws://relay.example','https://relay.example','wss://localhost','wss://127.1','wss://0x7f000001','wss://[::1]','wss://192.168.0.1','wss://relay.local','wss://user:pass@relay.example','wss://relay.example/#x','wss://relay.example/\n','wss://relay.example\\@localhost',null]) assert.equal(safeRelayHint(input),undefined,String(input));
  assert.equal(safeRelayHint('wss://RELAY.example:443/'),'wss://relay.example');
  assert.equal(safeRelayHint('wss://relay.example/path?x=1'),'wss://relay.example/path?x=1');
});
