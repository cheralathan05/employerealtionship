import React from 'react';
import ReactDOM from 'react-dom/client';
import { Providers } from '@/components/providers';
import { installDesktopTransport } from './lib/desktop-transport';
import App from './App';
import './index.css';

installDesktopTransport();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Providers>
      <App />
    </Providers>
  </React.StrictMode>,
);
