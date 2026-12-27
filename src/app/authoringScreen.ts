type AuthoringModule =
  typeof import('../features/authoring/AuthoringPreviewScreen')

let loaded: AuthoringModule | undefined

/** The authoring screen once its code has arrived; readers never download it. */
export function getAuthoringScreen() {
  return loaded?.AuthoringPreviewScreen
}

export async function loadAuthoringScreen(): Promise<void> {
  loaded ??= await importAuthoringScreen()
}

async function importAuthoringScreen(): Promise<AuthoringModule> {
  try {
    return await import('../features/authoring/AuthoringPreviewScreen')
  } catch (error) {
    // Chromium keeps failing a module address that failed once and names it in
    // the error. Asking for it under a new address is what makes a retry work.
    const failedUrl = /https?:\/\/\S+/.exec(String(error))?.[0]
    if (!failedUrl || new URL(failedUrl).origin !== window.location.origin) {
      throw error
    }
    const retryUrl = new URL(failedUrl)
    retryUrl.searchParams.set('retry', String(Date.now()))
    return import(/* @vite-ignore */ retryUrl.href) as Promise<AuthoringModule>
  }
}
