import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on port 3000 (npm run dev in /server); Vite forwards /api calls to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
