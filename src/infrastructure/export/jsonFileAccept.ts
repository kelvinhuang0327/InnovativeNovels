import { Capacitor } from '@capacitor/core'

/**
 * `accept` value for file inputs that take a .json file.
 *
 * Android's file picker filters by MIME type only, and Android 9 and earlier, as well as some
 * file providers, label .json files as generic binary or text. Without those types the user's own
 * backup is greyed out. The file content is validated after it is chosen either way.
 */
export function jsonFileAccept(platform: string): string {
  const accept = '.json,application/json'
  return platform === 'android' ? `${accept},application/octet-stream,text/plain` : accept
}

export const JSON_FILE_ACCEPT = jsonFileAccept(Capacitor.getPlatform())
