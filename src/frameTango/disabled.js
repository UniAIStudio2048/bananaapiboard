// Default sites retain their existing locale and login flow.
export function installFrameTango(app) {
  app.config.globalProperties.$frameTango = false
  app.component('FrameLanguage', () => null)
}
