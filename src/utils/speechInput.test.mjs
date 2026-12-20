import test from 'node:test'
import assert from 'node:assert/strict'
import { speechInput, speechIssue } from './speechInput.js'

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
