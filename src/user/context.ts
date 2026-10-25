import {createContext} from 'react';
import type {ProfileReference} from '../post/body';
export const UserInfoContext=createContext<((references:readonly ProfileReference[],opener:HTMLElement,keyboard?:boolean)=>void)|undefined>(undefined);
