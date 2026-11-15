import type {CustomReaction,ReactionSelection} from './events';
import {createContext} from 'react';
export const EmojiPickerContext=createContext<((opener:HTMLElement,select:(emoji:ReactionSelection)=>void,custom?:readonly CustomReaction[],unicodeOnly?:boolean)=>void)|undefined>(undefined);
