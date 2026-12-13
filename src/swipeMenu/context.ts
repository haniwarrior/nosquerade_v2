import {createContext} from 'react';
import type {Note} from '../timeline/store';
import type {SwipeMenuController} from './controller';
export interface SwipeAction {note:Note;fixed?:boolean;mode:'copy'|'move'|'rate'|'bookmark';opener:HTMLElement;returnTarget?:HTMLElement;keyboard:boolean;controller:SwipeMenuController}
export const SwipeActionContext=createContext<((action:SwipeAction)=>void)|undefined>(undefined);

export const RatingViewerContext=createContext<string|undefined>(undefined);
