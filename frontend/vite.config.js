import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  envPrefix: ['VITE_', 'REACT_APP_'], // Vite only exposes VITE_ by default
  server: {
    port: 3000,
    // the Express API runs on 5000; proxying keeps the browser on one origin (no CORS)
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
  test: {
    coverage: {
      include: ['src/components/**', 'src/utils/**', 'src/api/**', 'src/hooks/**', 'src/pages/**'],
      thresholds: { statements: 70, lines: 70 },
    },
  },
})

