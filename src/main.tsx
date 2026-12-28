import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter';
import '@fontsource/source-code-pro/500.css';
import '@fontsource/source-code-pro/600.css';
import '@fontsource/source-code-pro/700.css';
import './styles.css';
import App from './App';

// iOS Safari mengabaikan user-scalable=no: cubit untuk memperbesar ditahan lewat event gesture
for (const e of ['gesturestart', 'gesturechange']) document.addEventListener(e, (ev) => ev.preventDefault(), { passive: false });

// Android dengan "paksa aktifkan zoom" (dan sebagian browser HP) mengabaikan viewport & CSS: tahan sentuhan dua jari
document.addEventListener('touchmove', (ev) => { if (ev.touches.length > 1) ev.preventDefault(); }, { passive: false });

registerSW({ immediate: true });
createRoot(document.getElementById('root')!).render(<App />);
