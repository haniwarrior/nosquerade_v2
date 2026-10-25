import {createContext} from 'react';
import type {ProfileReference} from '../post/body';
export type UserInfoOrigin='author'|'mention';
export const UserInfoContext=createContext<((references:readonly ProfileReference[],opener:HTMLElement,keyboard?:boolean,origin?:UserInfoOrigin)=>void)|undefined>(undefined);
