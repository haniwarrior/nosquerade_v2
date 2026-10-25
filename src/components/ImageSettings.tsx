import {useSyncExternalStore} from 'react';
import type {ComposerController} from '../compose/controller';
import {IMAGE_SERVERS,QUALITY_LABELS,type ImageQuality,type ImageServer} from '../upload/settings';
export function ImageSettingsPanel({controller}:{controller:ComposerController}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),value=state.images;
 return <div className="image-settings"><h3>メディアアップロード</h3>
  <label>画像アップロード先<select aria-label="画像アップロード先" value={value.server} disabled={!state.owner} onChange={e=>controller.setImages({...value,server:e.currentTarget.value as ImageServer})}>{IMAGE_SERVERS.map(server=><option key={server} value={server}>{server}</option>)}</select></label>
  <label>画像縮小：{QUALITY_LABELS[value.quality-1]}<input aria-label="画像縮小" type="range" min="1" max="4" step="1" value={value.quality} disabled={!state.owner} onChange={e=>controller.setImages({...value,quality:Number(e.currentTarget.value) as ImageQuality})}/></label>
  <p className="fine-print">アップロード先と画像縮小設定は現在のアカウントに自動保存します。処理中の画像は選択時の設定を使用し、次の選択から新しい設定を使います。縮小時はJPEG以外をPNGへ変換し、アニメーションは静止画になります。画像は1枚32MiB・4000万画素まで、動画は1件200MiBまで対応します。動画は縮小せずそのまま送信します。</p>
  {state.error&&<p className="notice" role="alert">{state.error}</p>}
 </div>;
}
