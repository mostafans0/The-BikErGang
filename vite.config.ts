import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

// Vite + React + Tailwind v4 config for the React Router SPA.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // Development: forward /api to the API server (server/), so the browser sees
  // one origin and the session cookie is first-party. In production the API's
  // own CORS rule (FRONTEND_ORIGIN) governs cross-origin access instead.
  server: {
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', changeOrigin: false },
    },
  },
  // Pre-bundle the heavy 3D libraries at server start so the Fitting Room's
  // lazy chunk doesn't race Vite's on-demand dependency optimizer.
  optimizeDeps: {
    include: ['three', '@react-three/fiber', '@react-three/drei', '@mediapipe/tasks-vision'],
  },
})
