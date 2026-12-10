import { t as translateUi } from '@/i18n'
import { waitForLayerJob } from '@/api/canvas/layerSeparation.js'
import { buildLayerComposition } from './layerComposition.js'

// 图层分离任务轮询放在模块级：节点被虚拟化卸载后仍能继续回写；节点重新挂载时按 jobId 续接。
const activeJobs = new Map()

function findNode(canvasStore, nodeId) {
  return canvasStore.nodes.find(node => node.id === nodeId) || null
}

export function trackLayerSeparationJob({ canvasStore, nodeId, jobId, onDone }) {
  if (!jobId || activeJobs.has(jobId)) return activeJobs.get(jobId) || null
  const promise = waitForLayerJob(jobId, {
    onProgress(job) {
      const node = findNode(canvasStore, nodeId)
      if (!node || node.data?.layerComposition?.jobId !== jobId) return
      if (job.status === 'running' || job.status === 'pending') {
        canvasStore.updateNodeData(nodeId, { progress: job.progress || translateUi('layerSeparation.splitting') })
      }
    }
  }).then(job => {
    const node = findNode(canvasStore, nodeId)
    if (!node || node.data?.layerComposition?.jobId !== jobId) return
    const result = job.result || {}
    const previous = node.data.layerComposition || {}
    const composition = buildLayerComposition(result, {
      jobId,
      sourceNodeId: previous.sourceNodeId || null,
      request: previous.request || null
    })
    const previewUrl = result.previewUrl || result.background?.url
    canvasStore.updateNodeData(nodeId, {
      status: 'success',
      progress: null,
      error: null,
      layerComposition: composition,
      output: { type: 'image', url: previewUrl, urls: [previewUrl] }
    })
    onDone?.({ composition, failedLayers: composition.failedLayers })
  }).catch(error => {
    const node = findNode(canvasStore, nodeId)
    if (!node || node.data?.layerComposition?.jobId !== jobId) return
    canvasStore.updateNodeData(nodeId, {
      status: 'error',
      progress: null,
      error: error.message || translateUi('layerSeparation.splitFailed'),
      layerComposition: { ...(node.data.layerComposition || {}), status: 'error' }
    })
    onDone?.({ error })
  }).finally(() => activeJobs.delete(jobId))
  activeJobs.set(jobId, promise)
  return promise
}

export function resumeLayerSeparationJob(canvasStore, node) {
  const composition = node?.data?.layerComposition
  if (composition?.status === 'processing' && composition.jobId) {
    trackLayerSeparationJob({ canvasStore, nodeId: node.id, jobId: composition.jobId })
  }
}
