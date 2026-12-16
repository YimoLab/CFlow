import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './design/fonts/fonts.css';
import './design/authnexus-scope.css';
import './styles.css';
import './design/authnexus-theme.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
