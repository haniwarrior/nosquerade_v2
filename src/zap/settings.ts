export const MAX_ZAP_SATS=100_000_000;
export interface ZapSettings {defaultSats:number;warningSats:number}
export const DEFAULT_ZAP:ZapSettings={defaultSats:21,warningSats:1000};
export function sats(value:unknown):number|undefined {
 if(typeof value==='string'&&!/^[1-9][0-9]{0,8}$/.test(value))return;
 if(typeof value!=='string'&&typeof value!=='number')return;
 const n=Number(value);return Number.isSafeInteger(n)&&n>0&&n<=MAX_ZAP_SATS?n:undefined;
}
export function zapSettings(value:unknown):ZapSettings|undefined {
 if(!value||typeof value!=='object')return;const v=value as ZapSettings;
 if(typeof v.defaultSats!=='number'||typeof v.warningSats!=='number')return;
 if(sats(v.defaultSats)===undefined||sats(v.warningSats)===undefined)return;
 return {defaultSats:v.defaultSats,warningSats:v.warningSats};
}
