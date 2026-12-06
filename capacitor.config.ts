import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.reedup.app',
  appName: 'Reedup',
  webDir: 'dist',
  // Никаких удалённых URL и cleartext: OTA меняет локальный бандл, а не грузит сайт.
  server: {
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [],
  },
  android: {
    allowMixedContent: false,
  },
}

export default config
