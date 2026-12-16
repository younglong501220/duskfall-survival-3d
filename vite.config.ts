import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import pkg from './package.json';

// 每次建置的版本編號：手機分頁放了一夜還在跑舊版時，用它提醒玩家更新
const BUILD_ID = (process.env.GITHUB_SHA ?? '').slice(0, 7) || Date.now().toString(36);

function versionFile(): Plugin {
  return {
    name: 'duskfall-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig(() => ({
  base: './',
  plugins: [react(), tailwindcss(), versionFile()],
  define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(BUILD_ID), 'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version) },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
  build: {
    chunkSizeWarningLimit: 1500,
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
