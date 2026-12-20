import test from 'node:test'
import assert from 'node:assert/strict'
import { speechInput, speechIssue } from './speechInput.js'

test('only Qwen cloning sends a reference length cap, including on older nodes', () => {
  const input = (mode, max_prompt_audio_length) => speechInput('qwen', { mode, max_prompt_audio_length }, { audio: 'connected' }, '试音')
  assert.equal(input('clone').max_prompt_audio_length, 10)
  assert.equal(input('clone', 3).max_prompt_audio_length, 3)
  assert.equal(input('clone', 30).audio, 'connected')
  for (const mode of ['design', 'tts']) assert.ok(!('max_prompt_audio_length' in input(mode, 3)))
  assert.ok(!('max_prompt_audio_length' in speechInput('seed', { max_prompt_audio_length: 3 }, {}, '试音')))
})

test('changing modes drops unrelated references and text', () => {
  const settings = { mode: 'video_dubbing', audio: 'a', speaker: 'x', target_language: 'en' }
  const refs = { video: 'v', image: 'i' }
  const dub = speechInput('seed', settings, refs, '上一次文案')
  assert.equal(dub.video, 'v')
  assert.ok(!dub.prompt && !dub.audio && !dub.speaker)
  const split = speechInput('seed', { ...settings, mode: 'separate' }, refs, '分轨')
  assert.equal(split.audio, 'a')
  assert.ok(!split.speaker && !split.video)
  assert.match(speechIssue({mode:'video_voiceover', prompt:'配音'}), /视频/)
  assert.match(speechIssue({mode:'clone', name:'名字', text:'台词', audio:'a'}), /授权/)
})
