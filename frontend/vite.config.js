import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const gatewayUrl = env.VITE_GATEWAY_URL || 'http://localhost:8080';
  const proxy = {
    target: gatewayUrl,
    changeOrigin: true,
  };

  return {
    plugins: [react()],
    define: {
      __GATEWAY_URL__: JSON.stringify(gatewayUrl),
    },
    server: {
      proxy: {
        '/auth': proxy,
        '/links': proxy,
        '/stats': proxy,
        '/reports': proxy,
      },
    },
  };
});
