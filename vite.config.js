import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/assets/templates': 'http://localhost:8787',
      '/storage': 'http://localhost:8787',
    },
  },
})