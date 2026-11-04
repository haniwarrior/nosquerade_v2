/** NIP-89 identity for newly signed kind:1 posts and kind:1111 replies. */
export const NOSQUERADE_CLIENT_TAG=Object.freeze([
 'client',
 'nosquerade',
 '31990:f08a93704245801d7e5e6377f878e9c3ea2dfdf7419dc89efcf2b5d7a5f627d9:nosquerade',
 'wss://relay-jp.haniwar.com',
]);
export function postClientTags(tags:readonly (readonly string[])[],enabled:boolean):string[][]{
 const result=tags.filter(tag=>tag[0]!=='client').map(tag=>[...tag]);
 if(enabled)result.push([...NOSQUERADE_CLIENT_TAG]);
 return result;
}
