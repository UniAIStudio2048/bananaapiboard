import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { seedModes } from './speechInput.js'
import { buildSeedToolJobs, seedStemOptions, submitSeedToolJobs, seedToolResult } from './seedMediaTools.js'

const video = 'https://media.example/source.mp4'
const audio = 'https://media.example/source.mp3'
const model = 'tenant-seed'
const space = { spaceType: 'team', teamId: 'team' }
const dub = { kind: 'video', url: video, languages: ['en','ja'], enhancement: 'high', subtitles: true }
const split = { kind: 'audio', url: audio, stem: 'all' }
const jobs = input => buildSeedToolJobs({ ...input, model, space })

test('toolbar actions replace only the two Seed tool tabs', () => {
  assert.deepEqual(Object.keys(seedModes), ['generate', 'video_voiceover'])
  for (const [kind, name] of [['video','Video'], ['audio','Audio']]) {
    const file = readFileSync(new URL('../components/canvas/nodes/' + name + 'Node.vue', import.meta.url), 'utf8')
    const bar = file.slice(file.indexOf('class="' + kind + '-toolbar'))
    assert.match(bar.slice(0,bar.indexOf('class="toolbar-btn icon-only"')), new RegExp('<SeedMediaTool[^>]+kind="' + kind + '"'))
  }
})

test('dubbing requests one composite video per selected language and preserves space and speech settings', () => {
  assert.equal(jobs({...dub, languages:[]}).length, 0)
  const requests = jobs(dub)
  assert.deepEqual(requests.map(item=>item.body.target_language), ['en','ja'])
  assert.deepEqual(requests[0].body, { ...space, model, mode:'video_dubbing', video, target_language:'en',
    dialogue_enhancement:'high', include_video:true, subtitles:true, output_format:'mp3', sample_rate:44100 })
  assert.match(requests[1].title, /日语/)
})

test('stem presets and custom text use the selected audio only', () => {
  assert.deepEqual(Object.keys(seedStemOptions), ['voice','background','effects','all','custom'])
  for (const stem of Object.keys(seedStemOptions)) {
    const [{body}] = jobs({ ...split, stem, description:'  雨声  ' })
    assert.equal(body.mode,'separate')
    assert.equal(body.audio,audio)
    assert.ok(body.prompt && !body.video)
    if (stem==='custom') assert.equal(body.prompt,'雨声')
  }
  assert.equal(jobs({...split,stem:'custom',description:' '}).length, 0)
  assert.equal(jobs({...split,stem:'custom',description:'a'.repeat(10001)}).length, 0)
})

function fixture() {
  const source = {id:'source', position:{x:0,y:0}, data:{width:400, output:{url:video}}}
  return {
    activeTabId:'a', nodes:[source], edges:[],
    addNode(node) { const result={...node,id:'node'+this.nodes.length};this.nodes.push(result);return result },
    addEdge(edge) {this.edges.push(edge)},
    updateNodeData(id, patch) { Object.assign(this.nodes.find(n=>n.id===id).data,patch) },
    updateInactiveWorkflowTabNodeData(id, patch, tabId) {assert.equal(tabId,'a'); (this.inactive ??= []).push({id,patch})},
    clearSelection() {}
  }
}

test('jobs create connected, distinct outputs without overwriting the source, and isolate failures', async () => {
  const store=fixture()
  const original=structuredClone(store.nodes[0])
  await submitSeedToolJobs(store, 'source', jobs(dub), async body => {
    if (body.target_language==='en') throw new Error('不可用')
    return {task_id:'jp'}
  })
  assert.deepEqual(store.nodes[0],original)
  const [,first,second]=store.nodes
  assert.equal(first.type,'video')
  assert.notDeepEqual(first.position,second.position)
  assert.equal(first.data.error,'不可用')
  assert.equal(second.data.taskType,'audio-generation')
  assert.equal(second.data.taskId,'jp')
  assert.deepEqual(store.edges.map(e=>[e.source,e.target]),[['source',first.id],['source',second.id]])
})

test('a tab switch during acceptance updates only the submitting tab and stops further submissions', async () => {
  const store=fixture()
  let count=0
  await submitSeedToolJobs(store, 'source', jobs(dub), async () => {
    store.activeTabId='b'
    count++
    return {task_id:'first'}
  })
  assert.equal(count,1)
  assert.equal(store.inactive[0].patch.taskId,'first')
  assert.equal(store.inactive[1].patch.status,'error')
})

test('dubbed video, subtitle and multiple separated tracks survive polling', () => {
  const results=[{audio_url:audio},{audio_url:'track-two'}]
  const data={results, audio_url:audio, video_url:video, subtitle_url:'captions.srt'}
  const dubResult=seedToolResult('video_dubbing',data)
  assert.equal(dubResult.output.url,video)
  assert.equal(dubResult.output.type,'video')
  assert.equal(dubResult.speechResult.subtitle_url,'captions.srt')
  assert.equal(seedToolResult('video_dubbing',{audio_url:audio}).status,'error')
  const tracks=seedToolResult('separate',data)
  assert.equal(tracks.audioUrl,audio)
  assert.deepEqual(tracks.speechResult.results,results)
})

const stems = ['人声','独立音效','背景配乐和环境底声'].map((title,i)=>({title,audio_url:audio+'?stem='+i}))

test('one separation request fans out to three named sibling audio nodes even after duplicate completion', async () => {
  const { applySeedToolResult } = await import('./seedMediaTools.js')
  const store = fixture()
  store.nodes[0].type = 'audio-input'
  let submits = 0
  await submitSeedToolJobs(store,'source',jobs(split),async () => ({task_id:'split-'+ ++submits}))
  const pending = store.nodes[1]
  for (let i=0;i<2;i++) applySeedToolResult(store,pending.id,{results:stems, audio_url:stems[0].audio_url})
  assert.equal(submits,1)
  const outputs = store.nodes.slice(1)
  assert.equal(outputs.length,3)
  assert.deepEqual(outputs.map(n=>n.data.label),stems.map(t=>t.title))
  assert.deepEqual(store.edges.map(e=>[e.source,e.target]),outputs.map(n=>['source',n.id]))
  for (const [i,node] of outputs.entries()) {
    assert.equal(node.type,'audio')
    assert.equal(node.data.status,'success')
    assert.equal(node.data.audioUrl,stems[i].audio_url)
    assert.equal(node.data.audioData,node.data.output.url)
    assert.equal(node.data.output.url,node.data.audioUrl)
    assert.ok(!node.data.speechResult?.results || node.data.speechResult.results.length===1)
    if (i) assert.ok(node.position.y >= outputs[i-1].position.y+outputs[i-1].data.height)
  }
})

test('expanding a saved separation keeps the active track and downstream links on the old node', async () => {
  const { applySeedToolResult } = await import('./seedMediaTools.js')
  const store = fixture()
  store.nodes[0].type = 'audio'
  await submitSeedToolJobs(store,'source',jobs(split),async () => ({task_id:'old'}))
  const node = store.nodes[1]
  node.position = {x:821,y:180}
  store.updateNodeData(node.id,{status:'success',speechResult:{results:stems},audioUrl:stems[2].audio_url})
  store.addEdge({source:node.id,target:'downstream'})
  applySeedToolResult(store,node.id,node.data.speechResult)
  assert.equal(node.data.output.url,stems[2].audio_url)
  assert.equal(node.data.label,stems[2].title)
  assert.ok(store.nodes.slice(2).every(n=>n.position.x===821 && n.position.y>180))
  assert.equal(store.edges.filter(e=>e.source==='source').length,3)
  assert.ok(store.edges.some(e=>e.source===node.id&&e.target==='downstream'))
})

test('a single result or video requires just the pending node', async () => {
  const { applySeedToolResult } = await import('./seedMediaTools.js')
  for (const input of [split,{...dub,languages:['en']}]) {
    const store = fixture()
    await submitSeedToolJobs(store,'source',jobs(input),async () => ({task_id:'only'}))
    applySeedToolResult(store,store.nodes[1].id,{video_url:video,results:input.kind==='audio'?stems.slice(0,1):stems})
    assert.equal(store.nodes.length,2)
    assert.equal(store.nodes[1].data.output.url,input.kind==='video'?video:stems[0].audio_url)
  }
})
