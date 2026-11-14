import type {CustomReaction} from './events';
import {createContext} from 'react';
export const EmojiPickerContext=createContext<((opener:HTMLElement,select:(emoji:string)=>void,custom?:readonly CustomReaction[])=>void)|undefined>(undefined);
