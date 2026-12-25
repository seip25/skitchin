import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // rutas relativas: el build corre desde cualquier subcarpeta
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
