import test from 'node:test'
import assert from 'node:assert/strict'
import { listPreview } from './listPreview.js'
test('only transform unsigned stills on the configured media CDN',()=>{
  const url='https://filescos.nananobanana.cn/a/images/a.png'
  assert.equal(listPreview(url),url+'?imageMogr2/thumbnail/384x/format/webp/quality/80')
  for(const other of [url+'?signature=s',url.replace('.png','.gif'),url.replace('.png','.mp4'),url.replace('.cn/','.cn.test/'),'blob:a','',null]) assert.equal(listPreview(other),other)
})
