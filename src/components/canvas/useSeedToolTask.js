import { watch } from 'vue'
import apiClient from '@/api/client'
import { applySeedToolResult } from '@/utils/seedMediaTools'

// Both tools use the audio query endpoint, including tasks displayed on video nodes.
export function useSeedToolTask(props, store) {
  watch(() => {
    const data = props.data
    if (data?.readonly || data?.taskType !== 'audio-generation' || data.status !== 'processing') return
    return data.taskId && data.taskId === data.seedToolTaskId ? data.taskId : null
  }, (taskId, _, cleanup) => {
    if (!taskId) return
    const tabId = store.activeTabId
    let timer
    let stopped = false
    cleanup(() => {
      stopped = true
      clearTimeout(timer)
    })
    const active = () => !stopped && tabId === store.activeTabId &&
      store.nodes.some(node => node.id === props.id && node.data.taskId === taskId && node.data.status === 'processing')
    async function poll() {
      let result
      try {
        result = await apiClient.get('/api/audio/query/' + taskId, { seedAudio: true })
      } catch (error) {
        if ([400, 403, 404].includes(error.response?.status)) result = { status: 'failed', data: {error_message: error.message} }
      }
      if (!active()) return
      if (result?.status === 'failed') {
        store.updateNodeData(props.id, { status: 'error', error: result.data?.error_message || '音频任务失败' })
      } else if (result?.status === 'completed') {
        applySeedToolResult(store, props.id, result.data)
        window.dispatchEvent(new CustomEvent('user-info-updated'))
      } else timer = setTimeout(poll, 3000)
    }
    poll()
  }, { immediate: true })
}
