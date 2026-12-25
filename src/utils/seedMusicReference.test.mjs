import test from 'node:test'
import assert from 'node:assert/strict'
import { describeMusic, prepareMusicReference } from './seedMusicReference.js'
import { speechInput } from './speechInput.js'

test('a pulsed reference produces tempo and dynamics, silence is rejected', () => {
  const samples = new Float32Array(16000 * 5)
  assert.throws(() => describeMusic(samples, 16000), /静音/)
  for (let i = 0; i < samples.length; i++) {
    if (i % 8000 < 1600) samples[i] = 0.2 * Math.sin(i * 0.3)
  }
  assert.match(describeMusic(samples, 16000), /120 BPM.*起伏/)
})

test('the reported music prompt uses measured properties, never sends a voice URL, keeps video and the original node', async () => {
  const input = speechInput('seed', {include_video:true}, {audio:'source.wav',video:'movie.mp4'}, '参考 @音频1 生产一个类似的配乐')
  const body = await prepareMusicReference(input, async url => {
    assert.equal(url, 'source.wav')
    return '节奏约 120 BPM'
  })
  assert.match(body.prompt, /120 BPM/)
  assert.doesNotMatch(JSON.stringify(body), /source.wav|@音频|musicReference/)
  assert.equal(body.video, 'movie.mp4')
  assert.equal(body.include_video, true)
  assert.equal(input.audio, 'source.wav')
  await assert.rejects(prepareMusicReference(input, async () => { throw new Error('读取失败') }), /读取失败/)
})
