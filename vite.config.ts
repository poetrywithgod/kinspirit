import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  worker: { format: 'es' },
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  resolve: process.env.FAKE_LK ? { alias: { 'livekit-client': process.env.FAKE_LK } } : undefined,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'], globIgnores: ['**/amrnb-*.js', '**/amrWorker-*.js'] },
      includeAssets: ['logo-mark.png', 'logo-word.png'],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      manifest: {
        name: 'Kinspirit',
        short_name: 'Kinspirit',
        description:
          'Chat as simple as WhatsApp, meetings as capable as Zoom, built for organizations and for low data.',
        theme_color: '#2C0107',
        background_color: '#2C0107',
        id: '/',
        lang: 'en',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        categories: ['social', 'communication', 'productivity'],
        start_url: '/',
        // Lets the phone's Share menu send files (music, voice recordings, photos, documents) to Kinspirit.
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'files',
                accept: [
                  'audio/*', '.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus', '.flac', '.amr',
                  'image/*', 'video/*', 'application/pdf', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.zip',
                ],
              },
            ],
          },
        },
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
