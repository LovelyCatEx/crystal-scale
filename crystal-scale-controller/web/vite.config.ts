import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** dev 下前端由 vite 提供,`/api/*` 代理到服务端;生产下前端被内嵌进服务端产物,不需要这一层。 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 6011,
    proxy: {
      '/api': 'http://localhost:6010',
    },
  },
});
