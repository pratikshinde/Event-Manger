import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './decor'; // registers every decor type
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
