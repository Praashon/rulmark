import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html'),
      },
      output: {
        manualChunks: {
          'vendor-pdfjs': ['pdfjs-dist'],
          'vendor-react': ['react', 'react-dom'],
          'vendor-state': ['dexie', 'minisearch', 'zustand'],
          'vendor-ui': ['roughjs', 'lucide-react'],
        },
      },
    },
  },
});
