import {createContext} from 'react';
export const EmojiPickerContext=createContext<((opener:HTMLElement,select:(emoji:string)=>void)=>void)|undefined>(undefined);
