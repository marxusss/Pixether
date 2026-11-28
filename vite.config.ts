import { defineConfig } from 'vite';
import typegpu from 'unplugin-typegpu/vite';

export default defineConfig({
  plugins: [typegpu()],
  base: './',
  build: { license: { fileName: 'THIRD_PARTY_LICENSES/dependencies.md' } },
});
