import {createContext} from 'react';
import type {ZapReceiptStore} from './receiptStore';
export const ZapReceiptContext=createContext<ZapReceiptStore|undefined>(undefined);
