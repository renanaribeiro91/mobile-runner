import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ root: 'ui', base: './', build: { outDir: '../dist', emptyOutDir: true }, plugins: [react()] });
