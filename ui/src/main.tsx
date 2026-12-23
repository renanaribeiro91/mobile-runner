import { createRoot } from 'react-dom/client';
import './theme';
import '@fontsource-variable/inter';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
