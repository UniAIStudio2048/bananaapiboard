import test from 'node:test'
import assert from 'node:assert/strict'
import { createObserver } from './canvasMetrics.js'

function setup(kind='image') {
  const events = []
  let visit = 'session'
  const obs = createObserver(() => visit && ({consent:true,visit}), event=>events.push(event))
  const args = [kind,'tab','node','task']
  const media = { currentSrc:'https://frametango.com/current', isConnected:true, complete:true, naturalWidth:40, naturalHeight:50 }
  const show = () => obs.display(...args,media)
  const begin = () => obs.begin(kind,'tab','node')?.('task')
  const result = () => obs.result(...args,media.currentSrc)
  return {events,obs,args,media,begin,result,show,withdraw:()=>{visit=null}}
}

test('old or merely completed tasks, wrong tab/node, wrong media and broken previews never activate',()=>{
  const m=setup()
  m.result(); m.show()
  m.begin(); m.show(); m.result()
  m.obs.display('image','wrong','node','task',m.media)
  m.obs.display('image','tab','other','task',m.media)
  m.obs.display('image','tab','node','other',m.media)
  m.obs.display(...m.args,{...m.media,currentSrc:'https://frametango.com/old'})
  m.obs.display(...m.args,{...m.media,naturalWidth:0})
  assert.equal(m.events.length,0)
  m.show(); m.result(); m.show()
  assert.equal(m.events.length,1)
  assert.deepEqual(Object.keys(m.events[0]).sort(),['consent','kind','submittedAt','task','visit'])
})

test('playback requires advancing decoded frames. A poster, duration or seek is insufficient',()=>{
  const m=setup('video')
  m.begin(); m.result()
  let frames=1
  Object.assign(m.media,{currentTime:0.1,readyState:3,videoWidth:100,videoHeight:100,getVideoPlaybackQuality:()=>({totalVideoFrames:frames})})
  m.show()
  m.media.currentTime+=1; m.show()
  assert.equal(m.events.length,0)
  frames++; m.media.currentTime+=0.1; m.show(); m.show()
  assert.equal(m.events.length,1)
})

test('withdrawal and replacement generation cancel previous evidence',()=>{
  const m=setup()
  m.begin(); m.result(); m.obs.begin('image','tab','node')?.('new'); m.show()
  m.begin(); m.result(); m.withdraw(); m.show()
  assert.equal(m.events.length,0)
})
