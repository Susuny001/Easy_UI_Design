import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'

// Nexus 工作台（复用 dsh-open-a2a-net/nexus-stage）构建到 public/，
// 由 Node 服务以 /app/:projectId shell 注入会话密钥后提供。
const distDir = fileURLToPath(new URL('./public', import.meta.url))

export default defineConfig({
  plugins: [],
  base: './',
  root: 'nexus-stage',
  resolve: { alias: { '@': fileURLToPath(new URL('./nexus-stage/src', import.meta.url)) } },
  build: {
    outDir: distDir,
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
