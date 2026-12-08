import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import App from './App.jsx';

try {
  const t = localStorage.getItem('od_tema');
  if (t === 'claro' || t === 'oscuro') {
    document.documentElement.setAttribute('data-tema', t);
  }
} catch {}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
