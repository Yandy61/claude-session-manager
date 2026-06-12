import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// dev 模式下代理到后端，生产由 Express 直接托管 dist
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:13456',
    },
  },
})
