import {createContext} from 'react';
import type {ComposerController} from './controller';
import type {Lookup} from '../nostr/repository';
export const RepostContext=createContext<{controller:ComposerController;lookup:Lookup;before:()=>void}|undefined>(undefined);
