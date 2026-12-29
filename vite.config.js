import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['localhost', '127.0.0.1', '192.168.254.121', '.vercel.app'],
    proxy: {
      '/api': 'http://localhost:8787',
      '/assets/templates': 'http://localhost:8787',
      '/storage': 'http://localhost:8787',
    },
  },
})