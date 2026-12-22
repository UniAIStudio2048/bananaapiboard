import { localizedPattern } from '../../../i18n/sourceAssertions.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = readFileSync(new URL('./ImageNode.vue', import.meta.url), 'utf8')
const commitSource = readFileSync(new URL('../../../stores/canvas/mediaUploadCommit.js', import.meta.url), 'utf8')

test('源图和生成图的历史按钮在右上角操作行末尾垂直居中', () => {
  const rows = [...source.matchAll(/<div class="image-corner-actions[^"]*">([\s\S]*?)<\/div>/g)]
  assert.equal(rows.length, 2)
  assert.match(rows[0][1], /upload-overlay-btn[\s\S]*<NodeResultHistory[^>]*\/>\s*$/)
  assert.match(rows[1][1], /replace-output-image-btn[\s\S]*<NodeResultHistory[^>]*\/>\s*$/)
  for (const row of rows) assert.match(row[0], /class="image-corner-actions[^"]* media-corner-actions"/)
})

test('图片与视频的操作行统一控制历史、预览和替换按钮的尺寸与显隐', () => {
  const video = readFileSync(new URL('./VideoNode.vue', import.meta.url), 'utf8')
  assert.match(video, /class="video-overlay-actions media-corner-actions">\s*<NodeResultHistory[^>]*\/>\s*<button class="overlay-action-btn"[\s\S]*?video-replace-anchor/)
  for (const node of [source, video]) assert.ok(node.includes('../media-corner-actions.css'))
  const css = readFileSync(new URL('../media-corner-actions.css', import.meta.url), 'utf8')
  assert.match(css, /\.media-corner-actions\s*\{[^}]*align-items: center;[^}]*opacity: 0;[^}]*pointer-events: none;/)
  assert.match(css, /:hover > \.media-corner-actions,[\s\S]*:has\(:focus-visible\)\s*\{[^}]*opacity: 1;/)
  assert.match(css, /width: 34px;\s*height: 34px;/)
  assert.ok(css.includes('canvas-theme-light'))
})

test('generated output preview exposes an icon-only replace upload button', () => {
  const outputPreviewMatch = source.match(
    /<div\s+v-else-if="hasOutput"[\s\S]*?class="preview-images"[\s\S]*?<\/div>\s*<!-- 有上游连接时/
  )
  assert.ok(outputPreviewMatch, 'output preview block should exist')
  const outputPreview = outputPreviewMatch[0]

  assert.match(outputPreview, /class="[^"]*\breplace-output-image-btn\b[^"]*"/)
  assert.match(outputPreview, localizedPattern(/title="替换图片"/))
  assert.match(outputPreview, localizedPattern(/aria-label="替换图片"/))
  assert.match(outputPreview, /@click\.stop="triggerReplaceOutputUpload"/)
})

test('generated output preview exposes an icon-only full preview button', () => {
  const outputPreviewMatch = source.match(
    /<div\s+v-else-if="hasOutput"[\s\S]*?class="preview-images"[\s\S]*?<\/div>\s*<!-- 有上游连接时/
  )
  assert.ok(outputPreviewMatch, 'output preview block should exist')
  const outputPreview = outputPreviewMatch[0]

  assert.match(outputPreview, /class="[^"]*\bpreview-output-image-btn\b[^"]*"/)
  assert.match(outputPreview, localizedPattern(/title="全图预览"/))
  assert.match(outputPreview, localizedPattern(/aria-label="全图预览"/))
  assert.match(outputPreview, /@click\.stop="handleToolbarPreview"/)
})

test('output replace upload action swaps the displayed output to the local blob immediately', () => {
  assert.match(source, /const REPLACE_OUTPUT_IMAGE_ACTION = 'replace-output-image'/)
  assert.match(source, /function triggerReplaceOutputUpload\(\)/)
  assert.match(source, /pendingAction\.value = REPLACE_OUTPUT_IMAGE_ACTION/)

  const handleFileUploadMatch = source.match(/async function handleFileUpload\(event\) \{[\s\S]*?\n\}/)
  assert.ok(handleFileUploadMatch, 'handleFileUpload should exist')
  assert.match(handleFileUploadMatch[0], /actionType === REPLACE_OUTPUT_IMAGE_ACTION/)
  assert.match(handleFileUploadMatch[0], /handleReplaceOutputImageFlow\(blobUrl\)/)

  const replaceFlowMatch = source.match(/function handleReplaceOutputImageFlow\(blobUrl\) \{[\s\S]*?\n\}/)
  assert.ok(replaceFlowMatch, 'handleReplaceOutputImageFlow should exist')
  assert.match(replaceFlowMatch[0], /status: 'success'/)
  assert.match(replaceFlowMatch[0], /output:\s*\{[\s\S]*url: blobUrl,[\s\S]*urls: \[blobUrl\]/)
  assert.match(replaceFlowMatch[0], /uploadId: null/)
  assert.match(replaceFlowMatch[0], /assetId: null/)
  assert.match(replaceFlowMatch[0], /isUploading: false/)
})

test('source image replacement clears the previous upload identity before uploading', () => {
  const updateSourceMatch = source.match(/async function updateSourceImage\(event\) \{[\s\S]*?\n\}/)
  assert.ok(updateSourceMatch, 'updateSourceImage should exist')
  assert.match(updateSourceMatch[0], /uploadId: null/)
  assert.match(updateSourceMatch[0], /assetId: null/)
  assert.match(updateSourceMatch[0], /isUploading: true/)
})

test('background upload replacement keeps output url and urls fields in sync', () => {
  const uploadAsyncMatch = source.match(/async function uploadImageFileAsync\(file, blobUrl, nodeId\) \{[\s\S]*?\n\}/)
  assert.ok(uploadAsyncMatch, 'uploadImageFileAsync should exist')
  assert.match(uploadAsyncMatch[0], /canvasStore\.commitMediaUpload\(/)
  assert.match(uploadAsyncMatch[0], /mediaType: 'image'/)
  assert.match(commitSource, /next\.url === from/)
  assert.match(commitSource, /replaceArray\(next\.urls, from, to\)/)
})
