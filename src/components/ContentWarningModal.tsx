import {useState} from 'react';
import {ComposeDialog,type DialogProps} from './ComposeDialog';
import '../styles/content-warning.css';
export function ContentWarningModal({reason,onConfirm,...dialog}:DialogProps&{reason?:string;onConfirm:(reason:string)=>void}){
 const [value,setValue]=useState(reason??'');
 return <ComposeDialog {...dialog} className="cw-modal" title="CW（コンテンツ警告）" closeLabel="CW設定を閉じる">
 <form className="cw-modal__body" onSubmit={e=>{e.preventDefault();onConfirm(value);}}><label>警告理由（任意）<input type="text" value={value} onChange={e=>setValue(e.currentTarget.value)}/></label><div className="cw-modal__actions"><button type="button" onClick={dialog.onClose}>キャンセル</button><button className="cw-modal__save" type="submit">確定</button></div></form>
 </ComposeDialog>;
}
