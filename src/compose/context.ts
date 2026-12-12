import {createContext} from 'react';
import type {Note} from '../timeline/store';
import type {ComposeMode} from './target';
export const ComposeContext=createContext<((mode:ComposeMode,event:Note,opener:HTMLElement,articleMode?:import('../article/data').ArticleMode)=>void)|undefined>(undefined);
