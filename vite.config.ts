import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // .ehpk は端末内から相対パスで配信されるため必須(絶対パスだと起動しない)
  server: {
    host: true, // LAN内の実機(Even Hubアプリ)からアクセスできるよう全インターフェースにバインド
    port: 5173,
  },
})
