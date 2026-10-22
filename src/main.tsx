import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { TimelineStore } from './timeline/store';
import { createTimelineClient } from './nostr/client';
import { DEFAULT_RELAYS } from './nostr/config';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/post-card.css';

const store = new TimelineStore(Math.floor(Date.now()/1000), DEFAULT_RELAYS);
// Network ownership is outside React render/effects, including StrictMode probes.
let stop = createTimelineClient(store);
const hide = () => stop();
const show = (event: PageTransitionEvent) => { if (event.persisted) stop = createTimelineClient(store); };
window.addEventListener('pagehide', hide);
window.addEventListener('pageshow', show);
const root = createRoot(document.getElementById('root')!);
root.render(<StrictMode><App store={store}/></StrictMode>);
if (import.meta.hot) import.meta.hot.dispose(() => {
  stop(); root.unmount();
  window.removeEventListener('pagehide', hide);
  window.removeEventListener('pageshow', show);
});
