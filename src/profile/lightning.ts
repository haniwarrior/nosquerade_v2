/** LUD-16 syntax only. No normalization, resolution, or payment-capability check. */
export function lightningAddress(value:unknown):string|undefined{
 if(typeof value!=='string'||value.length>318||value!==value.trim())return;
 const match=/^([a-z0-9_.+-]{1,64})@([A-Za-z0-9.-]+)$/.exec(value);if(!match)return;
 const domain=match[2],labels=domain.split('.');
 if(domain.length>253||labels.length<2||!/[a-z]/i.test(labels.at(-1)!)||!labels.every(label=>label.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)))return;
 return value;
}
