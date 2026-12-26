import { createRoot } from 'react-dom/client';
import './app/theme/model/theme';
import '@fontsource-variable/inter';
import { App } from './app/shell/components/App';
import './app/shell/styles/styles.css';

createRoot(document.getElementById('root')!).render(<App />);
