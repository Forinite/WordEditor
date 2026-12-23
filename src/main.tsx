import '@fontsource/fira-sans/latin-400.css';
import '@fontsource/fira-sans/latin-500.css';
import '@fontsource/fira-sans/latin-600.css';
import '@fontsource/fira-sans/latin-ext-400.css';
import '@fontsource/fira-sans/latin-ext-500.css';
import '@fontsource/fira-sans/latin-ext-600.css';
import 'lxgw-wenkai-webfont/lxgwwenkai-regular.css';
import './styles/app.css';
import { registerSW } from 'virtual:pwa-register';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { boot } from './state/store.ts';

createRoot(document.getElementById('root')!).render(<App />);
void boot();

// The desktop app already has every file on disk, so only the web version needs a cache.
if (import.meta.env.PROD && location.protocol.startsWith('http')) registerSW({ immediate: true });
