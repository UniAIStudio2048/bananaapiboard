const installedFontUrls = import.meta.env
  ? import.meta.glob('../assets/layer-fonts/*.{otf,ttf}', { eager: true, query: '?url', import: 'default' })
  : {}

export const FLOWX_LAYER_FONT_SOURCES = [
  { family: 'Alibaba Sans', label: 'fontAlibabaSans', file: 'alibaba-sans-regular.otf' },
  { family: 'DOUYU Font', label: 'fontDouyu', file: 'douyu-font.otf' },
  { family: 'HarmonyOS Sans SC', label: 'fontHarmony', file: 'harmonyos-sans-sc-regular.ttf' },
  { family: 'IPix', label: 'fontIPix', file: 'ipix.ttf' },
  { family: 'OPPOSans', label: 'fontOppo', file: 'opposans-regular.ttf' },
  { family: 'Alibaba PuHuiTi', label: 'fontPuHuiTi', file: 'alibaba-puhuiti-regular.otf' },
  { family: 'PangMenZhengDao', label: 'fontPangMen', file: 'pangmen-zhengdao.ttf' },
  { family: 'ZhenyanGB', label: 'fontZhenyan', file: 'reeji-zhenyan.ttf' },
  { family: 'SJ-ruihei-c', label: 'fontSanji', file: 'sanji-ruihei.ttf' }
]

export function installedFlowxLayerFonts(assetUrls) {
  return FLOWX_LAYER_FONT_SOURCES.flatMap(({ family, label, file }) => {
    const url = assetUrls[`../assets/layer-fonts/${file}`]
    if (!url) return []
    let loading
    return [{
      family,
      label,
      load() {
        loading ||= new FontFace(family, `url(${JSON.stringify(url)})`).load()
          .then(face => document.fonts.add(face))
          .catch(error => {
            loading = undefined
            throw error
          })
        return loading
      }
    }]
  })
}

export const LAYER_TEXT_FONTS = [
  { family: 'Noto Sans SC', label: 'fontSans', load: () => import('@fontsource/noto-sans-sc/400.css') },
  { family: 'Noto Serif SC', label: 'fontSerif', load: () => import('@fontsource/noto-serif-sc/400.css') },
  { family: 'ZCOOL XiaoWei', label: 'fontDisplay', load: () => import('@fontsource/zcool-xiaowei/400.css') },
  ...installedFlowxLayerFonts(installedFontUrls)
]

export async function loadLayerTextFont(layer) {
  const font = LAYER_TEXT_FONTS.find(item => item.family === layer.fontFamily) || LAYER_TEXT_FONTS[0]
  await font.load()
  await document.fonts.load(`16px "${font.family}"`, String(layer.text ?? ''))
  return font.family
}

export function paintLayerText(context, layer, family) {
  const { width, height } = context.canvas
  const lines = String(layer.text ?? '').split(/\r?\n/)
  const lineHeight = height / lines.length
  context.clearRect(0, 0, width, height)
  context.font = `${lineHeight * 0.72}px "${family}", sans-serif`
  context.fillStyle = layer.color || '#ffffff'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  lines.forEach((line, index) => context.fillText(line, width / 2, (index + 0.5) * lineHeight, width * 0.96))
}
