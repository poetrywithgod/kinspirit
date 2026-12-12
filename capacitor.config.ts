import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.kinspirit.app',
  appName: 'Kinspirit',
  webDir: 'dist',
  android: { allowMixedContent: false },
  server: { androidScheme: 'https' },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#2C0107', showSpinner: false },
    StatusBar: { style: 'DARK', backgroundColor: '#2C0107' },
    Keyboard: { resize: 'body' },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
}

export default config
