import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// エクスポートするZIPに同梱する静的ビューアー。public/viewer に出力され、アプリが取り込む
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: 'public/viewer',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/viewer/main.tsx',
      output: { entryFileNames: 'viewer.js', assetFileNames: 'viewer[extname]', inlineDynamicImports: true },
    },
  },
});
