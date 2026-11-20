import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import 'pdfjs-dist/web/pdf_viewer.css';
import './styles/reader.css';
import { App } from './App.js';

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
