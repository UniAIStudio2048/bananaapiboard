import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('audio toolbar pairs each action with a distinct SVG icon', () => {
  const source = readFileSync(new URL('./AudioNode.vue', import.meta.url), 'utf8')
  const toolbar = source.split('class="audio-toolbar">')[1].split('class="speed-editor')[0]
  assert.match(toolbar, /<SeedanceReviewButton[^>]*>\s*<template #icon>\s*<ShieldCheck /)
  for (const [handler, icon] of Object.entries({
    openAudioEditor: 'Scissors',
    toggleSpeedEditor: 'Gauge',
    handleToolbarDownload: 'Download',
    handleToolbarPreview: 'Maximize'
  })) {
    assert.match(toolbar, new RegExp('"' + handler + '"[^>]*>\\s*<' + icon + ' '))
  }
})
