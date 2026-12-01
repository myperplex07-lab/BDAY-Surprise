import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function localTimeApiPlugin(): Plugin {
  return {
    name: 'local-time-api',
    configureServer(server) {
      server.middlewares.use('/api/time', (req, res) => {
        const now = Date.now();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Access-Control-Expose-Headers', 'Date, X-Server-Time');
        res.setHeader('X-Server-Time', String(now));
        res.statusCode = 200;
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(JSON.stringify({ now }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localTimeApiPlugin()],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei'],
          audio: ['tone'],
        },
      },
    },
  },
});
