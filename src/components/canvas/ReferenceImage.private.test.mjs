import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { privateCanvasImagePath } from '../../utils/privateCanvasImage.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
for (const node of ['ImageNode', 'VideoNode']) {
  test(node + ' 参考图先识别原始私有地址，普通图片保留原缩略逻辑', () => {
    const panel = read('./nodes/' + node + '.vue').split('v-for="(img, index) in referenceImages"')[1].split('class="panel-frame-label"')[0]
    assert.match(panel, /<PrivateCanvasImage\s+v-if="isNodeVisible && privateCanvasImagePath\(img, getTenantId\(\)\)"[^>]*:src="img"[^>]*:data-private-reference="img"[^>]*thumbnail/)
    assert.match(panel, /<CanvasNodeImage v-else-if="isNodeVisible" :src="getNodePreviewImageUrl\(img\)"/)
  })
}

test('引用条和提示词悬停只复用匹配的已认证图片，不能匿名回退', () => {
  const code = read('../../composables/useImageHoverPreview.js').match(/function showImagePreview\(url, event\) \{[^]*?\n\}/)[0]
  const base = 'https://site.example/media'
  const url = base + '/tenant/images/a.png'
  const images = [ {dataset: {privateReference: url + 'b'}, src: 'blob:other'} ]
  const shown = []
  const ctx = { clearTimeout() {}, setTimeout(fn) { fn() }, hideTimer: null, showTimer: null, targetEl: null,
    getTenantId: () => 'tenant', privateCanvasImagePath: (src, tenant) => privateCanvasImagePath(src, tenant, base),
    SHOW_DELAY: 0, doShow: src => shown.push(src) }
  runInNewContext(code, ctx)
  const event = { currentTarget: { closest: () => ({ querySelectorAll: () => images }) } }
  ctx.showImagePreview(url, event)
  assert.deepEqual(shown, [])
  images.push({dataset: {privateReference: url}, src: 'blob:current'})
  ctx.showImagePreview(url, event)
  ctx.showImagePreview('https://files.example/public.png', event)
  assert.deepEqual(shown, ['blob:current', 'https://files.example/public.png'])
})

test('@ 菜单的缩略图与悬浮预览均识别私有图片', () => {
  const popup = read('./PromptMentionPopup.vue')
  assert.match(popup, /<PrivateCanvasImage[^>]*privateCanvasImagePath\(item.url, getTenantId\(\)\)/)
  assert.match(popup, /<PrivateCanvasImage[^>]*preview.type === 'image'[^>]*preview.privatePath/)
})

test('提示词正文的 @ 引用在普通缩略图之前识别私有原图，并保留悬停关联', () => {
  const tag = read('./PromptMediaTag.vue')
  const thumb = tag.split('class="prompt-media-tag-thumb"')[1].split('class="prompt-media-tag-text"')[0]
  assert.match(thumb, /<PrivateCanvasImage\s+v-else-if="privateCanvasImagePath\(media\?\.url, getTenantId\(\)\)"\s+:src="media.url"\s+:data-private-reference="media.url"\s+thumbnail[\s\S]*?<img\s+v-else-if="previewSrc && !hasPreviewError"/)
  assert.match(tag, /\.prompt-media-tag-thumb :deep\(img\)[^{]*\{[^}]*object-fit: cover/)
})
