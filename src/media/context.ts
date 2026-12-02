import {createContext} from 'react';
export interface MediaTarget {author?:string;url:string;kind:'image'|'video'}
export const MediaContext=createContext<((target:MediaTarget,opener:HTMLElement)=>void)|undefined>(undefined);
