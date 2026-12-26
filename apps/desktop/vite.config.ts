import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../admin/src'),
      'next/navigation': path.resolve(__dirname, './src/shims/next-navigation.tsx'),
      'next/link': path.resolve(__dirname, './src/shims/next-link.tsx'),
    },
  },
  define: {
    'process.env': {},
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
});
