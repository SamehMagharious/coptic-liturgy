import type { CapacitorConfig } from "@capacitor/cli";

// Native shells for iOS and Android wrap the same web build (dist/).
// First time: `npx cap add ios` and `npx cap add android` (needs Xcode / Android Studio),
// then `npm run cap:sync` after every web build.
const config: CapacitorConfig = {
  appId: "org.copticliturgy.follow",
  appName: "Coptic Liturgy",
  webDir: "dist",
  backgroundColor: "#faf6ee",
};

export default config;
