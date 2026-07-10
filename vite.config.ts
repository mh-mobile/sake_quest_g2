import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: true, // LAN内の実機(Even Hubアプリ)からアクセスできるよう全インターフェースにバインド
    port: 5173,
  },
})
