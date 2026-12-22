import { t as translateUi } from '@/i18n'
import { showAlert } from '@/composables/useCanvasDialog'
import { captureNodeWrite } from '@/utils/nodeWriteGuard.js'

// 轻量总览和完整图片节点复用同一条替换路径。
export async function dropNodeImage(store, nodeId, file) {
  if (!file) return
  if (!file.type.startsWith('image/')) {
    await showAlert(translateUi('uiMessages.m52f1d4e0eb9e'), translateUi('common.info'))
    return
  }
  const current = captureNodeWrite(store, nodeId, data => data.sourceImages?.[0])
  try {
    const { uploadImages } = await import('@/api/canvas/nodes')
    const [url] = await uploadImages([file])
    if (!current()) return
    if (!url) throw new Error('图片上传未返回地址')
    store.updateNodeData(nodeId, { nodeRole: 'source', sourceImages: [url] })
    for (const edge of store.edges) {
      if (edge.source === nodeId) store.updateNodeData(edge.target, { referenceImages: [url] })
    }
  } catch (error) {
    console.error('[ImageNode] 拖拽上传失败:', error)
    if (current()) await showAlert(translateUi('canvas.imageNode.uploadFailed'), translateUi('common.error'))
  }
}
