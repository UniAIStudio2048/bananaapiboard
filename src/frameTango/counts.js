// Only choose forms for product copy. Interpolation runs afterwards so user text is opaque.
const units = {
  en: ['credit', 'credits'], de: ['Punkt', 'Punkte'], fr: ['point', 'points'],
  es: ['punto', 'puntos'], pt: ['ponto', 'pontos'], ru: ['балл', 'баллов', 'балла'],
  ar: ['نقطة', 'نقطة', 'نقاط']
}
const rules = new Map()
function select(lang, amount, [one, other, few]) {
  if (!rules.has(lang)) rules.set(lang, new Intl.PluralRules(lang))
  const form = rules.get(lang).select(Number(amount))
  return form === 'one' ? one : form === 'few' && few ? few : other
}

export function creditUnit(lang, amount, fallback) {
  return units[lang] ? select(lang, amount, units[lang]) : fallback
}

const nouns = {
  es: { nodos: ['nodo','nodos'], personajes: ['personaje','personajes'], imágenes: ['imagen','imágenes'] },
  pt: { nós: ['nó','nós'], personagens: ['personagem','personagens'], imagens: ['imagem','imagens'] },
  fr: { nœuds: ['nœud','nœuds'], personnages: ['personnage','personnages'], images: ['image','images'] },
  de: { Charaktere: ['Charakter','Charaktere'], Bilder: ['Bild','Bilder'] },
  ru: { узлов: ['узел','узлов','узла'], персонажей: ['персонаж','персонажей','персонажа'],
    изображений: ['изображение','изображений','изображения'] }
}
export function countText(lang, key, text, params) {
  if (lang === 'en') {
    return text.replace(/\{(\w+)\} (concurrent tasks|days|hours|minutes|seconds|(?:permanent |package )?credits|layers|runs|images|videos|files|tasks|nodes|users|items|characters|references|panoramas|elements|refs|selections|students)\b/g,
      (match, name) => Number(params[name]) === 1 ? match.slice(0, -1) : match)
  }
  if (key === 'uiMessages.mce34bc46d6b9' && units[lang]) return '{value1} ' + creditUnit(lang, params.value1)
  if (key.startsWith('canvas.') && nouns[lang] && params.count != null) {
    return text.replace(/\{count\} (\p{L}+)/gu, (match, noun) => {
      const forms = nouns[lang][noun]
      return Array.isArray(forms) ? '{count} ' + select(lang, params.count, forms) : match
    })
  }
  return text
}
