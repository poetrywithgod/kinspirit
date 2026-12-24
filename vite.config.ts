import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import legacy from '@vitejs/plugin-legacy'
import browserslist from 'browserslist'
import { browserslistToTargets } from 'lightningcss'
import { VitePWA } from 'vite-plugin-pwa'

// Oldest phones we still serve: iPhone 6 / 5s (iOS 12) and iPhone 6s / 7 (iOS 15), older Android browsers.
const OLD_PHONES = ['ios >= 12', 'safari >= 12', 'chrome >= 70', 'android >= 7', 'firefox >= 78']

const BUILD_TIME = new Date().toISOString()

export default defineConfig({
  worker: { format: 'es' },
  build: { target: ['es2018', 'safari12', 'chrome70', 'firefox78'], cssMinify: 'lightningcss' },
  // Adds the -webkit- versions and old-browser equivalents (inset, etc.) that iPhones before iOS 15 / 16 need.
  css: { transformer: 'lightningcss', lightningcss: { targets: browserslistToTargets(browserslist(OLD_PHONES)) } },
  define: { __BUILD_TIME__: JSON.stringify(BUILD_TIME) },
  resolve: process.env.FAKE_AGORA ? { alias: { 'agora-rtc-sdk-ng': process.env.FAKE_AGORA, 'agora-rtm': process.env.FAKE_AGORA_RTM ?? process.env.FAKE_AGORA } } : undefined,
  plugins: [
    react(),
    // /version.json says which build is live. Open copies of the app read it to learn a newer version exists,
    // even when the browser's own service-worker update check did not notice (see updateNotice.ts).
    {
      name: 'kinspirit-version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v: BUILD_TIME }) })
      },
    },
    // One modern bundle (older syntax, so iOS 12+ can read it) plus only the polyfills those phones are missing.
    legacy({ targets: OLD_PHONES, modernTargets: OLD_PHONES, renderLegacyChunks: false, modernPolyfills: true }),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'], globIgnores: ['**/amrnb-*.js', '**/amrWorker-*.js', '**/AgoraRTC_N-*.js', '**/agora-rtm-*.js', '**/pdf-*.js', '**/pdf.worker-*.js', '**/xlsx-*.js', '**/mammoth*.js', '**/jszip*.js'] },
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
