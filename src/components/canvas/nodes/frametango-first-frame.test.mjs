import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveExternalMediaErrorMessage, localizeExternalMediaErrorPayload } from '../../../utils/externalMediaError.js'
import { formatVideoNodeErrorMessage, formatVideoNodeAsyncErrorMessage } from './video-error-message.js'

for (const [error, messages] of [
  ['private_frame_unavailable', {
    en: 'The first frame could not be retrieved. No video was submitted.',
    'zh-CN': '无法读取视频首帧，未提交视频生成。',
    'zh-TW': '無法讀取影片首幀，未提交影片生成。'
  }],
  ['auto_review_failed', {
    en: 'The first frame did not pass content review. Choose another image.',
    'zh-CN': '首帧未通过内容审核，请更换图片。',
    'zh-TW': '首幀未通過內容審核，請更換圖片。'
  }]
]) {
  for (const [language, expected] of Object.entries(messages)) {
    test(`FrameTango first frame preserves ${error} feedback in ${language} on submission and polling`, () => {
      const payload = { error, message: messages['zh-CN'], error_i18n: { code: error, messages } }
      const model = 'seedance-2.5'
      const message = resolveExternalMediaErrorMessage(payload, 'Generation failed', language)
      assert.equal(formatVideoNodeErrorMessage(message, { model }), expected)
      const result = localizeExternalMediaErrorPayload({ ...payload, fail_reason: error }, 'Generation failed', language)
      assert.equal(formatVideoNodeAsyncErrorMessage(result.fail_reason, model), expected)
      assert.equal(result.error_i18n.code, error)
    })
  }
}
