import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { mockApi } from './mock/mockApi';

export default defineConfig({
  plugins: [react(), mockApi()],
  build: {
    rollupOptions: {
      input: {
        control: resolve(__dirname, 'index.html'),
        display: resolve(__dirname, 'display.html'),
      },
    },
  },
});
