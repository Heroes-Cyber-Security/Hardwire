import react from '@vitejs/plugin-react-swc'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': process.env.HARDWIRE_API_URL ?? 'http://localhost:8080',
    },
  },
})
