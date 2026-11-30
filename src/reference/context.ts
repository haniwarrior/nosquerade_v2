import {createContext} from 'react';
import type {Lookup} from '../nostr/repository';
import type {EventReference} from '../post/reply';
export const ReferenceContext=createContext<{lookup:Lookup;openEvent?:(reference:EventReference,origin:string,opener:HTMLElement)=>void;open:(references:readonly EventReference[],origin:string,opener:HTMLElement)=>void}|undefined>(undefined);
