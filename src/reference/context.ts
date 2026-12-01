import {createContext} from 'react';
import type {Lookup} from '../nostr/repository';
import type {DisplayReference} from '../post/coordinate';
export const ReferenceContext=createContext<{lookup:Lookup;openEvent?:(reference:DisplayReference,origin:string,opener:HTMLElement)=>void;open:(references:readonly DisplayReference[],origin:string,opener:HTMLElement)=>void}|undefined>(undefined);
