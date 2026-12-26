/** The app's own name where it names itself to a service (a request's User-Agent). */
export const REQUEST_NAME = 'AI-Dev-Conductor'

declare const __APP_NAME__: string

/** The name the app shows: package.json's build.productName, filled in by the build (electron.vite.config.ts,
 *  vitest.config.ts) as the version is. Code that no build ran has no name to read and takes the request name. */
export const APP_NAME: string = typeof __APP_NAME__ === 'string' && __APP_NAME__ ? __APP_NAME__ : REQUEST_NAME
