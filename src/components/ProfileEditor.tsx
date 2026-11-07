import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {AccountController} from '../account/controller';
import {ProfileEditorController,type ProfileEditPorts} from '../profile/editor';
import {PROFILE_FIELDS} from '../profile/editing';
import {IMAGE_TYPES} from '../upload/settings';
import '../styles/profile-editor.css';
export function ProfileEditor({owner,account,ports,onSaved,onCancel}:{onCancel:()=>void;owner:string;account:AccountController;ports:ProfileEditPorts;onSaved:()=>void}){
 // Construct inside effect so StrictMode cleanup cannot leave a disposed controller mounted.
 const [controller,setController]=useState<ProfileEditorController>();const saved=useRef(onSaved);saved.current=onSaved;
 useEffect(()=>{const current=new ProfileEditorController(owner,account,ports);setController(current);void current.load();const off=current.subscribe(()=>{if(current.getSnapshot().phase==='saved')saved.current();});return ()=>{off();current.dispose();};},[owner,account,ports]);
 return controller?<ProfileEditorForm controller={controller} onCancel={onCancel}/>:<p role="status">プロフィールを取得中…</p>;
}
export function ProfileEditorForm({controller,onCancel}:{controller:ProfileEditorController;onCancel:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),file=useRef<HTMLInputElement>(null),busy=state.phase==='loading'||state.phase==='saving'||state.phase==='uploading',disabled=busy||!state.loaded||state.pending;
 return <section className="post-card profile-editor" aria-label="プロフィール編集"><h2>プロフィール編集</h2>
 {state.phase==='loading'&&<p role="status">プロフィールを取得中…</p>}{state.missing&&<p>プロフィールは未登録です。保存すると新規作成します。</p>}
 <form noValidate onSubmit={event=>{event.preventDefault();void controller.save();}}>
 {PROFILE_FIELDS.map(key=><label className="profile-editor__field" key={key}><span>{key==='lud16'?'Lightningアドレス':key}</span>{key==='about'?<textarea value={state.draft[key]} disabled={disabled} onChange={event=>controller.change(key,event.currentTarget.value)}/>:<span className="profile-editor__input"><input type={key==='picture'?'url':'text'} value={state.draft[key]} disabled={disabled} onChange={event=>controller.change(key,event.currentTarget.value)}/>{key==='picture'&&<button type="button" aria-label="プロフィール画像をアップロード" disabled={disabled} onClick={()=>file.current?.click()}>🖼️</button>}</span>}</label>)}
 <input hidden ref={file} type="file" accept={IMAGE_TYPES.join(',')} onChange={event=>{const selected=event.currentTarget.files?.[0];event.currentTarget.value='';void controller.upload(selected);}}/>
 {state.error&&<p role="alert">{state.error}</p>}{state.pending&&<p>署名済みイベントを保持しています。再試行は同じIDを使用します。</p>}
 {state.phase==='uploading'&&<p role="status">画像をアップロード中…</p>}
 <div className="panel-actions profile-editor__actions"><button type="button" className="button-secondary" disabled={state.phase==='saving'||state.phase==='uploading'} onClick={()=>{controller.dispose();onCancel();}}>キャンセル</button><button className="button-primary" type="submit" disabled={busy||!state.loaded}>{state.phase==='saving'?'保存中…':state.pending?'同じイベントで再試行':'保存'}</button></div>
 {!state.loaded&&state.phase==='error'&&<button type="button" onClick={()=>void controller.load()}>再読み込み</button>}
 </form></section>;
}
