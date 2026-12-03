import test from 'node:test';
import assert from 'node:assert/strict';
import {bech32} from '@scure/base';
import {encodeEventLink,decodeEventLink} from '../src/post/eventLink';
const id='3e2b57c290ea2b39c8cba7f4df2c1bb851b51b71c7cc35282f7e24c30e1bee87';
test('kind 40 copy matches the supplied NIP-19 nevent exactly',()=>{
 assert.equal(encodeEventLink({id,kind:40}),'nevent1qvzqqqqq9qqzq03t2lpfp63t88yvhfl5mukphwz3k5dhr37vx55z7l3ycv8phm58rv4gp6');
});
test('nevent round trips every kind using only ID and big-endian kind, preserving the original',()=>{
 for(const kind of [0,1,40,1111,30023,65535,0xffffffff]){const event={id,kind},before=structuredClone(event),value=encodeEventLink(event);assert.deepEqual(decodeEventLink(value),{id,kindHint:kind,relayHints:[]});assert.ok(value.startsWith('nevent1'));assert.ok(!value.startsWith('nostr:'));const bytes=bech32.fromWords(bech32.decode(value as `nevent1${string}`,5000).words);assert.equal(bytes.length,40);assert.deepEqual(Array.from(bytes.slice(0,2)),[3,4]);assert.equal(new DataView(bytes.buffer,bytes.byteOffset+2,4).getUint32(0),kind);assert.deepEqual(Array.from(bytes.slice(6,8)),[0,32]);assert.deepEqual(event,before);}
});
test('invalid ID and kind fail explicitly instead of falling back to hex',()=>{
 for(const bad of ['',id.slice(1),'g'.repeat(64),'a'.repeat(65)])assert.throws(()=>encodeEventLink({id:bad,kind:40}));
 for(const kind of [-1,1.5,NaN,Infinity,0x100000000])assert.throws(()=>encodeEventLink({id,kind}));
});
