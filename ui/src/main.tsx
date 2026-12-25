import { createRoot } from 'react-dom/client';
import './app/theme';
import '@fontsource-variable/inter';
import { App } from './app/App';
import './app/styles.css';

createRoot(document.getElementById('root')!).render(<App />);
