import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const API = process.env.VITE_API_PROXY || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Only MoveNet is used for fall detection; skip MediaPipe's BlazePose runtime.
    alias: { '@mediapipe/pose': fileURLToPath(new URL('./src/lib/mediapipePoseStub.js', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Same-origin in development so the httpOnly session cookie just works.
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/socket.io': { target: API, ws: true, changeOrigin: true },
    },
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
});
