import {createContext} from 'react';
import type {Note} from '../timeline/store';
import type {PollController} from './controller';
export const PollContext=createContext<{controller:PollController;viewer?:string;open:(event:Note,opener:HTMLElement)=>void}|undefined>(undefined);
