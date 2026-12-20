/**
 * Canvas Store - 画布状态管理
 * 管理节点、连线、视口状态等
 */
import { defineStore } from 'pinia'
import { ref, computed, watch, toRaw, nextTick } from 'vue'
import { useVueFlow } from '@vue-flow/core'
import { t } from '@/i18n'
import { useTeamStore } from '@/stores/team'
import { sanitizeWorkflowForSave } from '@/utils/workflowSaveSanitizer'
import { isStaleTaskResultForInFlightNode, TASK_RESULT_FIELDS } from '@/utils/canvasTaskResultGuard'
import { syncPastedNodeSelection } from '@/utils/canvasPasteSelection'
import { buildDragConnectionEdge } from '@/utils/canvasLeftAddDrag'
import { withDefaultNodeSize } from '@/utils/canvasNodeDefaultSize'
import { sanitizeNodesForHistoryRestore } from './historyRestore'
import { createOpHistory } from './opHistory'
import { getGlobalNodeDataCache } from './nodeDataCache'
import { buildNodeDataWithRememberedParameters } from './nodeParameterMemory'
import { applyNodeDataPatchToTabs } from './tabNodePatch'
import { withResultHistory } from './nodeResultHistory.js'
import { markNodeGenerationSubmissionsDeleted } from './pendingGenerationSubmissions'
import { buildMediaUploadCommit, resolveMediaUploadCommitTarget } from './mediaUploadCommit'
import { cancelCanvasUpload } from '@/api/canvas/direct-upload.js'
import { useUploadManager } from './uploadManager'
import {
  getVisibleGroupGeometry,
  getVisibleNodeGroups,
  resolveVisibleGroupGeometryNodes
} from '@/utils/canvasBatchLayout'
import { resolveMultiConnectExtraSourceIds } from '@/utils/canvasMultiConnect'
import { planNodeConnectionTransfer } from '@/utils/canvasConnectionTransfer'

function cloneNodeDataValue(value) {
  if (value === undefined) return undefined

  const rawValue = toRaw(value)

  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(rawValue)
    } catch (error) {
      // Fall back to JSON cloning for Vue proxies or non-cloneable values.
    }
  }

  return JSON.parse(JSON.stringify(rawValue))
}

export function mergeNodeData(currentData = {}, patchData = {}) {
  const merged = {
    ...cloneNodeDataValue(currentData)
  }

  for (const [key, value] of Object.entries(patchData || {})) {
    merged[key] = cloneNodeDataValue(value)
  }

  return merged
}

export function cloneCanvasTabState({ nodes = [], edges = [], viewport = { x: 0, y: 0, zoom: 1 } } = {}) {
  return {
    nodes: cloneNodeDataValue(nodes) || [],
    edges: cloneNodeDataValue(edges) || [],
    viewport: { ...(viewport || { x: 0, y: 0, zoom: 1 }) }
  }
}

export const useCanvasStore = defineStore('canvas', () => {
  // ========== 节点和连线 ==========
  const nodes = ref([])
  const edges = ref([])
  
  // ========== 视口状态 ==========
  const viewport = ref({ x: 0, y: 0, zoom: 1 })
  
  // ========== 选中状态 ==========
  const selectedNodeId = ref(null)
  const selectedEdgeId = ref(null)
  const selectedNodeIds = ref([]) // 多选节点ID列表
  
  // ========== 编组相关 ==========
  const nodeGroups = ref([]) // 编组列表 [{ id, name, nodeIds: [], color }]
  
  // ========== 历史记录（撤销/重做） ==========
  // 🚀 op-based 历史栈：只存 diff，1000+ 节点画布历史内存降低 90%+
  let opHistory = createOpHistory({ maxSize: 50 })
  const historyByTab = new WeakMap()
  const historyStack = ref([])     // 兼容字段：长度反映 opHistory 栈深度
  const historyIndex = ref(-1)     // 当前历史位置（与 opHistory.index 同步）
  const maxHistoryLength = 20      // 🔧 进一步减小历史记录数，大画布性能优化
  const isHistoryAction = ref(false) // 是否正在执行历史操作（防止重复记录）
  let lastHistorySaveTime = 0      // 🔧 上次保存历史的时间（节流用）
  const HISTORY_THROTTLE_MS = 500  // 🔧 历史保存最小间隔（毫秒）- 增加到500ms减少内存压力
  const HISTORY_TRANSIENT_NODE_KEYS = [
    'dimensions', 'computedPosition', 'handleBounds', 'initialized',
    'isParent', 'dragging', 'resizing', 'selected', 'events'
  ]

  function syncHistoryRefs() {
    if (historyStack.value.length !== opHistory.length) {
      historyStack.value = new Array(opHistory.length).fill(null)
    }
    historyIndex.value = opHistory.index
  }

  function syncNodeGroupsFromVisibleNodes() {
    nodeGroups.value = getVisibleNodeGroups(nodes.value, nodeGroups.value)
  }
  
  // ========== 剪贴板 ==========
  const clipboard = ref(null)      // 复制的节点数据
  
  // ========== 图片编辑模式状态 ==========
  const editingNodeId = ref(null)        // 当前正在编辑的节点ID
  const editTool = ref(null)             // 当前编辑工具: 'repaint' | 'erase' | 'crop' | 'annotate' | null
  const editModeViewport = ref(null)     // 进入编辑模式前的视口状态（用于退出时恢复）
  
  // ========== UI 状态 ==========
  const isNodeSelectorOpen = ref(false)
  const nodeSelectorPosition = ref({ x: 0, y: 0 }) // 屏幕坐标（用于显示面板）
  const nodeSelectorFlowPosition = ref(null)       // 画布坐标（用于创建节点）
  const nodeSelectorTrigger = ref(null) // 'toolbar' | 'canvas' | 'node'
  const triggerNodeId = ref(null) // 触发节点ID（用于从节点创建下一个节点）

  // 待连接的连线状态（用于拖拽连线后显示虚拟连线）
  const pendingConnection = ref(null) // { sourceNodeId, sourceHandleId, targetPosition: {x, y} }
  
  // ========== 拖拽连线状态 ==========
  const isDraggingConnection = ref(false)  // 是否正在拖拽连线
  const dragConnectionSource = ref(null)   // 拖拽连线的源节点 { nodeId, handleId }
  const dragConnectionSourceIds = ref(null) // 多选批量连线：本次拖拽涉及的全部源节点ID（仅多选时为数组）
  const dragConnectionDirection = ref('forward') // 'forward' 从右侧输出拖出；'reverse' 从左侧输入拖出（连接对方输出）
  const pendingMultiConnectSourceIds = ref(null) // 多选批量连线：拖到空白处后，等待选择器创建下游节点时补连的源节点ID
  const dragConnectionStartPosition = ref({ x: 0, y: 0 }) // 拖拽连线的起始位置（画布坐标，+号按钮位置）
  const dragConnectionPosition = ref({ x: 0, y: 0 }) // 拖拽连线的当前位置（画布坐标，鼠标位置）
  const preventSelectorClose = ref(false)  // 防止选择器被立即关闭（用于连线拖拽后打开选择器的场景）
  
  const isContextMenuOpen = ref(false)
  const contextMenuPosition = ref({ x: 0, y: 0 })
  const contextMenuTargetNode = ref(null)
  
  // 画布右键菜单状态
  const isCanvasContextMenuOpen = ref(false)
  const canvasContextMenuPosition = ref({ x: 0, y: 0 })
  
  const isBottomPanelVisible = ref(true)
  
  // ========== 工作流元信息 ==========
  const workflowMeta = ref(null) // { id, name, description }
  
  // ========== 多标签状态 ==========
  const workflowTabs = ref([]) // 工作流标签列表 [{ id, name, workflowId, nodes, edges, viewport, hasChanges }]
  const activeTabId = ref(null) // 当前活动标签ID
  const maxTabs = 10 // 最大标签数量
  let incrementalWriter = null
  
  // ========== 计算属性 ==========
  const selectedNode = computed(() => {
    if (!selectedNodeId.value) return null
    return nodes.value.find(n => n.id === selectedNodeId.value)
  })
  
  const isEmpty = computed(() => nodes.value.length === 0)
  
  const nodeCount = computed(() => nodes.value.length)
  
  // 🔧 大画布性能模式计算属性
  // 用于自动启用简化渲染，提升 70-1000+ 节点时的流畅性
  const isLargeCanvas = computed(() => nodes.value.length > 30)  // 30+ 节点算大画布
  const isVeryLargeCanvas = computed(() => nodes.value.length > 60) // 60+ 节点算超大画布

  // 性能模式手动覆盖（来自 FPS 监控自动降级或用户偏好）
  // null 表示按节点数自动判定；显式值会覆盖自动判定。
  const performanceModeOverride = ref(null)

  // 🚀 1000+ 节点架构：四档分级渲染
  //   - full     (<50):    所有特效开启
  //   - optimized (50-200): 关闭非必要动画
  //   - reduced  (200-500): 强制 LOD 384、禁用对齐辅助线、禁用边动画
  //   - minimal  (>500):    全量降级 + HOC 真虚拟化 + history=3
  // baseline 表示"按节点数应处于的档"，作为 FPS 自适应恢复的上限
  const baselinePerformanceMode = computed(() => {
    const count = nodes.value.length
    if (count > 500) return 'minimal'
    if (count > 200) return 'reduced'
    if (count > 50) return 'optimized'
    return 'full'
  })

  const performanceMode = computed(() => {
    if (performanceModeOverride.value) return performanceModeOverride.value
    return baselinePerformanceMode.value
  })

  /**
   * 手动设置性能模式（用于自适应降级与用户偏好）
   * @param {'full'|'optimized'|'reduced'|'minimal'|null} mode null 恢复自动判定
   */
  function setPerformanceMode(mode) {
    if (mode !== null && !['full', 'optimized', 'reduced', 'minimal'].includes(mode)) {
      console.warn('[Canvas Store] setPerformanceMode: 无效的模式', mode)
      return
    }
    performanceModeOverride.value = mode
  }

  // 边索引：按 target 节点 ID 分组的边映射，O(1) 查找上游连接
  const edgesByTarget = computed(() => {
    const map = new Map()
    for (const edge of edges.value) {
      if (!map.has(edge.target)) {
        map.set(edge.target, [])
      }
      map.get(edge.target).push(edge)
    }
    return map
  })

  // 边索引：按 source 节点 ID 分组的边映射
  const edgesBySource = computed(() => {
    const map = new Map()
    for (const edge of edges.value) {
      if (!map.has(edge.source)) {
        map.set(edge.source, [])
      }
      map.get(edge.source).push(edge)
    }
    return map
  })

  // 节点索引：按 ID 快速查找
  const nodesById = computed(() => {
    const map = new Map()
    for (const node of nodes.value) {
      map.set(node.id, node)
    }
    return map
  })

  // 是否可以撤销（op-based：index >= 0 即代表有至少一条可撤销 diff）
  const canUndo = computed(() => historyIndex.value >= 0)

  // 是否可以重做
  const canRedo = computed(() => historyIndex.value < historyStack.value.length - 1)
  
  // 是否有剪贴板内容
  const hasClipboard = computed(() => clipboard.value !== null)
  
  // ========== 节点操作 ==========
  
  /**
   * 添加节点
   */
  function addNode(node, skipHistory = false) {
    // 如果没有工作流标签，先自动创建一个
    if (workflowTabs.value.length === 0) {
      createTab()
    }
    
    if (!skipHistory) {
      saveHistory({ force: true }) // 保存历史
    }
    
    // 标记当前标签有变更
    markCurrentTabChanged()
    
    const baseNodeData = {
      title: node.title || getDefaultTitle(node.type),
      // 新建的文本/图片/视频/音频节点未指定尺寸时统一为 4:3
      ...withDefaultNodeSize(node.type, node.data),
      status: node.data?.status || 'idle',
      estimatedCost: node.data?.estimatedCost || 0
    }

    const newNode = {
      id: node.id || generateId(),
      type: node.type,
      position: node.position || { x: 0, y: 0 },
      zIndex: node.zIndex !== undefined ? node.zIndex : 0,
      style: node.style || {},
      draggable: node.draggable !== undefined ? node.draggable : true,
      selectable: node.selectable !== undefined ? node.selectable : true,
      data: buildNodeDataWithRememberedParameters({
        type: node.type,
        baseData: baseNodeData,
        nodes: nodes.value
      })
    }
    
    nodes.value.push(newNode)
    newNode.data = { ...(newNode.data || {}), __collabDirty: true }
    const persistedNode = { ...newNode, data: { ...newNode.data } }
    delete persistedNode.data.__collabDirty
    incrementalWriter?.enqueue?.({ op: 'add', target: 'node', payload: persistedNode })
    
    // 如果是从另一个节点创建的，自动添加连线
    const multiConnectPrimarySourceId = triggerNodeId.value // 多选批量连线的主源 = 触发节点
    if (triggerNodeId.value) {
      console.warn('[Store] addNode 消费了 triggerNodeId:', triggerNodeId.value, '新节点:', newNode.id, '调用栈:', new Error().stack?.split('\n').slice(1, 4).join(' <- '))
      addEdge({
        source: triggerNodeId.value,
        target: newNode.id
      })
      triggerNodeId.value = null
    }

    // 多选批量连线：选择器创建的下游节点与主源连线已建，这里补齐其余选中源节点的连线
    const pendingMultiSourceIds = pendingMultiConnectSourceIds.value
    if (Array.isArray(pendingMultiSourceIds) && pendingMultiSourceIds.length > 0) {
      pendingMultiConnectSourceIds.value = null
      const extraSourceIds = resolveMultiConnectExtraSourceIds({
        sourceIds: pendingMultiSourceIds,
        primarySourceId: multiConnectPrimarySourceId,
        nodes: nodes.value,
        targetNode: newNode
      })
      for (const extraId of extraSourceIds) {
        addEdge({
          source: extraId,
          target: newNode.id,
          sourceHandle: 'output',
          targetHandle: 'input'
        })
      }
      console.log('[Store] 选择器创建节点后补齐多选批量连线', { newNodeId: newNode.id, extraSourceIds })
    }
    
    // 只有非编组节点才自动选中（编组节点由外部手动选中）
    if (node.type !== 'group') {
      selectNode(newNode.id)
    }
    
    return newNode
  }
  
  /**
   * 更新节点数据
   * 任何节点 data 字段的变更都立即标记当前标签为"待保存"，
   * 确保自动保存 / beforeunload beacon 能把内容真正写回数据库，
   * 杜绝刷新后内容丢失。
   *
   * options.silent = true 仅用于内部恢复/骨架填充等不需要持久化的场景。
   */
  function updateNodeData(nodeId, data, options = {}) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (node) {
      const baseVersion = Number(node.version) || 1
      if (!options.silent) data = withResultHistory(node, data)
      node.data = mergeNodeData(node.data, data)
      node.data.__collabDirty = true
      if (!options.skipStoryboardBindingSync) {
        syncOutgoingStoryboardBindings(nodeId)
      }
      if (!options.silent) {
        markCurrentTabChanged()
        incrementalWriter?.enqueue?.({ op: 'update', target: 'node', id: nodeId, baseVersion, payload: { id: nodeId, data } })
      }
    }
  }

  // 异步请求结束时用户可能已切到其他标签，此时当前 nodes 中没有该节点，需写回发起请求的标签。
  function updateNodeDataForTab(tabId, nodeId, data) {
    const tab = tabId !== activeTabId.value ? workflowTabs.value.find(item => item.id === tabId) : null
    if (!tab) return updateNodeData(nodeId, data)
    const node = tab.nodes?.find(item => item.id === nodeId)
    if (node) {
      node.data = mergeNodeData(node.data, withResultHistory(node, data))
      tab.hasChanges = true
    }
  }

  function commitMediaUpload({ nodeId, blobUrl, uploaded, mediaType, tabId = null }) {
    const target = resolveMediaUploadCommitTarget({
      nodes: nodes.value,
      edges: edges.value,
      workflowTabs: workflowTabs.value,
      activeTabId: activeTabId.value,
      tabId
    })
    if (!target) return false
    const result = buildMediaUploadCommit({
      nodes: target.nodes,
      edges: target.edges,
      nodeId,
      blobUrl,
      uploaded,
      mediaType
    })
    if (!result.sourcePatch) return false

    if (!target.isActive) {
      const applyPatch = (targetNodeId, patch) => {
        const node = target.nodes.find(item => item.id === targetNodeId)
        if (node) node.data = mergeNodeData(node.data, patch)
      }
      applyPatch(nodeId, result.sourcePatch)
      for (const downstream of result.downstreamPatches) {
        applyPatch(downstream.nodeId, downstream.patch)
      }
      target.tab.hasChanges = true
      if (blobUrl?.startsWith('blob:')) URL.revokeObjectURL(blobUrl)
      return true
    }

    updateNodeData(nodeId, result.sourcePatch, { skipStoryboardBindingSync: true })
    for (const downstream of result.downstreamPatches) {
      updateNodeData(downstream.nodeId, downstream.patch, { skipStoryboardBindingSync: true })
    }
    for (const edge of edges.value.filter(item => item.source === nodeId)) {
      propagateData(edge.source, edge.target, edge.targetHandle)
    }
    if (blobUrl?.startsWith('blob:')) URL.revokeObjectURL(blobUrl)
    return true
  }

  function markMediaUploadFailed({ nodeId, tabId = null, error }) {
    const target = resolveMediaUploadCommitTarget({
      nodes: nodes.value,
      edges: edges.value,
      workflowTabs: workflowTabs.value,
      activeTabId: activeTabId.value,
      tabId
    })
    if (!target) return false
    const node = target.nodes.find(item => item.id === nodeId)
    if (!node) return false
    const patch = {
      isUploading: false,
      uploadFailed: true,
      uploadError: error?.message || String(error || '上传失败')
    }

    if (!target.isActive) {
      node.data = mergeNodeData(node.data, patch)
      target.tab.hasChanges = true
      return true
    }

    updateNodeData(nodeId, patch)
    return true
  }

  function findInactiveWorkflowTabNode(nodeId, tabId = null) {
    if (!nodeId) return null
    for (const tab of workflowTabs.value) {
      if (!tab || (tabId && tab.id !== tabId) || tab.id === activeTabId.value) continue
      const node = Array.isArray(tab.nodes)
        ? tab.nodes.find(item => item?.id === nodeId)
        : null
      if (node) return { tab, node }
    }
    return null
  }

  function updateInactiveWorkflowTabNodeData(nodeId, data, tabId = null) {
    return applyNodeDataPatchToTabs(workflowTabs.value, activeTabId.value, nodeId, data, { tabId })
  }
  
  /**
   * 更新节点位置
   */
  function updateNodePosition(nodeId, position) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (node) {
      const baseVersion = Number(node.version) || 1
      node.position = position
      node.data = { ...(node.data || {}), __collabDirty: true }
      incrementalWriter?.enqueue?.({ op: 'update', target: 'node', id: nodeId, baseVersion, payload: { id: nodeId, position } })
    }
  }

  function updateNodePositionsBatch(positionsById) {
    if (!positionsById || typeof positionsById !== 'object') return

    nodes.value.forEach(node => {
      const position = positionsById[node.id]
      if (position) {
        node.position = { ...position }
      }
    })
  }

  function addNodeToGroup(nodeId, groupId) {
    const node = nodes.value.find(n => n.id === nodeId)
    const groupNode = nodes.value.find(n => n.id === groupId && n.type === 'group')
    if (!node || !groupNode) return

    const group = nodeGroups.value.find(g => g.id === groupId)
    const nodeIds = Array.from(new Set([...(groupNode.data?.nodeIds || group?.nodeIds || []), nodeId]))
    const nodeOffsets = {
      ...(groupNode.data?.nodeOffsets || {}),
      [nodeId]: {
        x: node.position.x - groupNode.position.x,
        y: node.position.y - groupNode.position.y
      }
    }

    if (group && !group.nodeIds.includes(nodeId)) {
      group.nodeIds.push(nodeId)
    }

    updateNodeData(nodeId, {
      groupId,
      groupColor: groupNode.data?.groupColor || group?.color || null
    })
    updateNodeData(groupId, {
      nodeIds,
      nodeOffsets
    })
    markCurrentTabChanged()
  }

  function clampNodePositionToGroup(node, groupNode) {
    const padding = 24
    const nodeWidth = Number(node?.dimensions?.width || node?.data?.width || node?.style?.width || 320)
    const nodeHeight = Number(node?.dimensions?.height || node?.data?.height || node?.style?.height || 240)
    const groupWidth = Number(groupNode?.data?.width || groupNode?.dimensions?.width || 400)
    const groupHeight = Number(groupNode?.data?.height || groupNode?.dimensions?.height || 300)
    const minX = groupNode.position.x + padding
    const minY = groupNode.position.y + padding
    const maxX = Math.max(minX, groupNode.position.x + groupWidth - nodeWidth - padding)
    const maxY = Math.max(minY, groupNode.position.y + groupHeight - nodeHeight - padding)

    return {
      x: Math.min(Math.max(node.position.x, minX), maxX),
      y: Math.min(Math.max(node.position.y, minY), maxY)
    }
  }

  function moveNodeToGroup(nodeId, targetGroupId = null) {
    const node = nodes.value.find(candidate => candidate.id === nodeId)
    if (!node || node.type === 'group') return false

    const sourceGroupId = node.data?.groupId || null
    if (sourceGroupId === targetGroupId) return false

    const targetGroupNode = targetGroupId
      ? nodes.value.find(candidate => candidate.id === targetGroupId && candidate.type === 'group')
      : null
    if (targetGroupId && !targetGroupNode) return false

    saveHistory({ force: true })

    if (sourceGroupId) {
      const sourceGroupNode = nodes.value.find(candidate => candidate.id === sourceGroupId && candidate.type === 'group')
      const sourceGroup = nodeGroups.value.find(candidate => candidate.id === sourceGroupId)
      const sourceOffsets = { ...(sourceGroupNode?.data?.nodeOffsets || {}) }
      delete sourceOffsets[nodeId]

      if (sourceGroupNode) {
        updateNodeData(sourceGroupId, {
          nodeIds: (sourceGroupNode.data?.nodeIds || []).filter(id => id !== nodeId),
          nodeOffsets: sourceOffsets
        })
      }
      if (sourceGroup) {
        sourceGroup.nodeIds = sourceGroup.nodeIds.filter(id => id !== nodeId)
      }
    }

    updateNodeData(nodeId, {
      groupId: null,
      groupColor: null
    })

    if (targetGroupNode) {
      const targetPosition = clampNodePositionToGroup(node, targetGroupNode)
      updateNodePosition(nodeId, targetPosition)
      addNodeToGroup(nodeId, targetGroupId)
    }

    markCurrentTabChanged()
    return true
  }
  
  /**
   * 删除节点
   */
  function removeNode(nodeId, options = {}) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (node && options.remote && node.data?.__collabDirty) {
      markCollaborationStale('remote_delete_conflict')
      return
    }
    if (node && !options.remote) incrementalWriter?.enqueue?.({ op: 'delete', target: 'node', id: nodeId, baseVersion: Number(node.version) || 1, payload: { id: nodeId } })
    if (!options.remote) {
      saveHistory({ force: true })
      markCurrentTabChanged()
    }
    cancelCanvasUpload(nodeId, activeTabId.value)
    useUploadManager().cancelNodeRetries(nodeId, activeTabId.value)
    markNodeGenerationSubmissionsDeleted(nodeId, { tabId: activeTabId.value })
    
    // 删除相关连线（通过 removeEdge 逐条删除，确保 Storyboard 格子图片同步清理）
    const edgesToRemove = edges.value.filter(
      e => e.source === nodeId || e.target === nodeId
    )
    edgesToRemove.forEach(e => removeEdge(e.id, options))
    
    nodes.value = nodes.value.filter(n => n.id !== nodeId)
    
    if (selectedNodeId.value === nodeId) {
      selectedNodeId.value = null
    }
    selectedNodeIds.value = selectedNodeIds.value.filter(id => id !== nodeId)
  }

  /**
   * 批量删除节点（只保存一次历史，避免多次 JSON 深拷贝导致卡顿）
   */
  function removeNodesBatch(nodeIds) {
    if (!nodeIds || !nodeIds.length) return
    
    saveHistory({ force: true })
    markCurrentTabChanged()
    
    const nodeIdSet = new Set(nodeIds)
    for (const nodeId of nodeIdSet) {
      cancelCanvasUpload(nodeId, activeTabId.value)
      useUploadManager().cancelNodeRetries(nodeId, activeTabId.value)
      markNodeGenerationSubmissionsDeleted(nodeId, { tabId: activeTabId.value })
    }
    
    const edgesToRemove = edges.value.filter(
      e => nodeIdSet.has(e.source) || nodeIdSet.has(e.target)
    )
    edgesToRemove.forEach(e => removeEdge(e.id))
    
    nodes.value = nodes.value.filter(n => !nodeIdSet.has(n.id))
    
    if (nodeIdSet.has(selectedNodeId.value)) {
      selectedNodeId.value = null
    }
    selectedNodeIds.value = selectedNodeIds.value.filter(id => !nodeIdSet.has(id))
  }
  
  /**
   * 选中节点
   */
  function selectNode(nodeId) {
    selectedNodeId.value = nodeId
    selectedEdgeId.value = null
  }
  
  /**
   * 取消选中
   */
  function clearSelection() {
    selectedNodeId.value = null
    selectedEdgeId.value = null
  }
  
  // ========== 连线操作 ==========
  
  /**
   * 添加连线
   */
  function addEdge(edge, options = {}) {
    const newEdge = {
      id: edge.id || (
        (edge.targetHandle && edge.targetHandle.startsWith('input-'))
          ? `e-${edge.source}-${edge.target}-${edge.targetHandle}`
          : `e-${edge.source}-${edge.target}`
      ),
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle || 'output',
      targetHandle: edge.targetHandle || 'input',
      animated: false
    }

    // 🔧 Storyboard 格子级输入：同一个 targetHandle 只允许一条入边（新的覆盖旧的）
    // 这样从外部拖入新图片到某个格子时，会替换该格子的“上游来源”
    if (
      typeof newEdge.targetHandle === 'string' &&
      newEdge.targetHandle.startsWith('input-')
    ) {
      // 通过 removeEdge 逐条删除旧边，确保对应格子图片同步清理后再写入新图片
      const oldCellEdges = edges.value.filter(e =>
        e.target === newEdge.target && e.targetHandle === newEdge.targetHandle
      )
      oldCellEdges.forEach(e => removeEdge(e.id, options))
    }
    
    // 检查是否已存在（同 source/target/handle 的重复边）
    const exists = edges.value.some(
      e => e.source === newEdge.source &&
           e.target === newEdge.target &&
           e.sourceHandle === newEdge.sourceHandle &&
           e.targetHandle === newEdge.targetHandle
    )
    
    if (!exists) {
      edges.value.push(newEdge)
      if (!options.remote) {
        newEdge.__collabDirty = true
        incrementalWriter?.enqueue?.({ op: 'add', target: 'edge', payload: { ...newEdge, __collabDirty: undefined } })
      }
      
      // 自动传递数据（包含 Storyboard 格子级替换）；远端操作已包含服务端状态，不能再次回写。
      if (!options.remote) propagateData(edge.source, edge.target, newEdge.targetHandle)
    }
    
    return newEdge
  }
  
  /**
   * 删除连线
   */
  function removeEdge(edgeId, options = {}) {
    // 在删除前查找边的信息，用于清理 Storyboard 格子图片
    const edge = edges.value.find(e => e.id === edgeId)
    if (edge && options.remote && edge.__collabDirty) {
      markCollaborationStale('remote_edge_delete_conflict')
      return
    }
    if (edge && !options.remote) incrementalWriter?.enqueue?.({ op: 'delete', target: 'edge', id: edgeId, baseVersion: Number(edge.version) || 1, payload: { id: edgeId } })

    // 先从数组中移除该边
    edges.value = edges.value.filter(e => e.id !== edgeId)

    // Storyboard 格子级连线删除后，只清除该连线实际占用的格子。
    // 其它无独立入边的格子可能来自批量生成或手动上传，不能一起清空。
    if (edge && edge.target) {
      const targetNode = nodes.value.find(n => n.id === edge.target)
      if (targetNode?.type === 'storyboard' && Array.isArray(targetNode.data.images)) {
        const removedCellIndex = getStoryboardCellIndexFromHandle(edge.targetHandle)
        const hasReplacementEdge = edges.value.some(e =>
          e.target === edge.target && e.targetHandle === edge.targetHandle
        )
        if (!options.remote && removedCellIndex !== null && !hasReplacementEdge && targetNode.data.images[removedCellIndex]) {
          const nextImages = [...targetNode.data.images]
          nextImages[removedCellIndex] = null
          updateNodeData(edge.target, { images: nextImages })
        }
      }
    }
  }

  function updateEdge(edgeId, patch = {}, options = {}) {
    const edge = edges.value.find(item => item.id === edgeId)
    if (!edge) return null
    const baseVersion = Number(edge.version) || 1
    Object.assign(edge, patch)
    if (!options.remote) edge.__collabDirty = true
    if (!options.remote) {
      incrementalWriter?.enqueue?.({
        op: 'update',
        target: 'edge',
        id: edgeId,
        baseVersion,
        payload: { id: edgeId, ...patch }
      })
    }
    return edge
  }

  function acknowledgeIncrementalResults(results = [], collabRevision) {
    const currentTab = getCurrentTab()
    if (currentTab && Number.isFinite(Number(collabRevision))) {
      currentTab.collabRevision = Math.max(Number(currentTab.collabRevision) || 0, Number(collabRevision))
    }
    for (const result of Array.isArray(results) ? results : []) {
      const target = result?.nodeId
        ? nodes.value.find(item => item.id === result.nodeId)
        : result?.edgeId ? edges.value.find(item => item.id === result.edgeId) : null
      // 持有编辑权时服务端发现节点/连线缺失（此前的 add 丢失）：用本地完整数据补发 add
      if (result?.missing) {
        if (target) {
          const payload = { ...target, ...(target.data ? { data: { ...target.data } } : {}) }
          delete payload.__collabDirty
          if (payload.data) delete payload.data.__collabDirty
          incrementalWriter?.enqueue?.({ op: 'add', target: result.nodeId ? 'node' : 'edge', payload })
        }
        continue
      }
      if (target && Number.isFinite(Number(result.version))) {
        target.version = Number(result.version)
        // 整份保存的节点基线同步推进：本地数据已包含这次增量写入，否则下一次整份保存会误判冲突
        if (result.nodeId && currentTab?.savedNodeVersions) {
          currentTab.savedNodeVersions[result.nodeId] = Number(result.version)
        }
        if (target.data) delete target.data.__collabDirty
        delete target.__collabDirty
      }
    }
  }

  function setIncrementalWriter(writer) {
    incrementalWriter = writer || null
  }

  async function flushIncrementalWriter(workflowId) {
    if (!incrementalWriter || typeof incrementalWriter.flush !== 'function') {
      return { skipped: true, reason: 'writer_unavailable' }
    }
    return incrementalWriter.flush(workflowId)
  }

  /**
   * 将节点的全部输入、输出连线迁移或复制到另一个节点。
   * @param {string} sourceNodeId 原节点 ID
   * @param {string} targetNodeId 目标节点 ID
   * @param {'move'|'copy'} mode Shift 为 move，Ctrl 为 copy
   * @returns {{ changed: boolean, mode: string, removed: number, added: number }}
   */
  function transferNodeConnections(sourceNodeId, targetNodeId, mode = 'move') {
    const sourceNode = nodes.value.find(node => node.id === sourceNodeId)
    const targetNode = nodes.value.find(node => node.id === targetNodeId)
    if (!sourceNode || !targetNode || sourceNodeId === targetNodeId) {
      return { changed: false, mode, removed: 0, added: 0 }
    }

    const plan = planNodeConnectionTransfer({
      edges: edges.value,
      sourceNodeId,
      targetNodeId,
      mode
    })
    if (plan.removeEdgeIds.length === 0 && plan.addEdges.length === 0) {
      return { changed: false, mode, removed: 0, added: 0 }
    }

    saveHistory({ force: true })
    for (const edgeId of plan.removeEdgeIds) removeEdge(edgeId)
    for (const edge of plan.addEdges) addEdge(edge)
    markCurrentTabChanged()

    return {
      changed: true,
      mode,
      removed: plan.removeEdgeIds.length,
      added: plan.addEdges.length
    }
  }

  function getStoryboardCellIndexFromHandle(handle) {
    if (typeof handle !== 'string' || !handle.startsWith('input-')) return null
    const index = Number(handle.slice('input-'.length))
    return Number.isInteger(index) && index >= 0 ? index : null
  }

  function getNodeImageUrlForPropagation(sourceNode) {
    if (!sourceNode?.data) return null

    if (sourceNode.data?.nodeRole === 'source' && sourceNode.data.sourceImages?.[0]) {
      return sourceNode.data.sourceImages[0]
    }

    if (sourceNode.data.output?.urls?.[0]) return sourceNode.data.output.urls[0]
    if (sourceNode.data.output?.url) return sourceNode.data.output.url
    if (sourceNode.data.sourceImages?.[0]) return sourceNode.data.sourceImages[0]
    if (sourceNode.data.images?.[0]) return sourceNode.data.images[0]
    return null
  }

  /**
   * 断开节点的所有输入连线
   * @param {string} nodeId 节点ID
   */
  function disconnectNodeInputs(nodeId) {
    const edgesToRemove = edges.value.filter(e => e.target === nodeId)
    if (edgesToRemove.length > 0) {
      saveHistory({ force: true })
      edgesToRemove.forEach(e => removeEdge(e.id))
      markCurrentTabChanged()
    }
  }

  /**
   * 断开节点指定 targetHandle 的输入连线
   * @param {string} nodeId 节点ID
   * @param {string} targetHandle 目标端口ID，如 'input-4'
   */
  function disconnectNodeHandle(nodeId, targetHandle) {
    const edgesToRemove = edges.value.filter(e => e.target === nodeId && e.targetHandle === targetHandle)
    if (edgesToRemove.length > 0) {
      saveHistory({ force: true })
      edgesToRemove.forEach(e => removeEdge(e.id))
      markCurrentTabChanged()
    }
  }

  /**
   * 交换 Storyboard 两个格子对应的连线 targetHandle
   * 当用户在编辑模式下拖拽交换格子图片时，连线也必须跟着交换，
   * 否则 clearCell 按当前格子索引断线时会找不到对应连线。
   * @param {string} nodeId  Storyboard 节点 ID
   * @param {number} idxA    格子索引 A
   * @param {number} idxB    格子索引 B
   */
  function swapCellEdges(nodeId, idxA, idxB) {
    const handleA = `input-${idxA}`
    const handleB = `input-${idxB}`

    // 找到两个格子各自的入边
    const edgeA = edges.value.find(e => e.target === nodeId && e.targetHandle === handleA)
    const edgeB = edges.value.find(e => e.target === nodeId && e.targetHandle === handleB)

    // 交换 targetHandle 和 id
    if (edgeA) {
      edgeA.targetHandle = handleB
      edgeA.id = `e-${edgeA.source}-${nodeId}-${handleB}`
    }
    if (edgeB) {
      edgeB.targetHandle = handleA
      edgeB.id = `e-${edgeB.source}-${nodeId}-${handleA}`
    }
  }

  /**
   * 数据传递：从源节点传递输出到目标节点
   */
  function propagateData(sourceId, targetId, targetHandle = null) {
    const sourceNode = nodes.value.find(n => n.id === sourceId)
    const targetNode = nodes.value.find(n => n.id === targetId)
    
    if (!sourceNode || !targetNode) return
    
    let inheritedData = null
    
    // 1. 源图节点优先传递用户当前上传/替换的 sourceImages
    if (
      sourceNode.data.nodeRole === 'source' &&
      (sourceNode.type === 'image-input' || sourceNode.type === 'image') &&
      sourceNode.data.sourceImages?.length
    ) {
      inheritedData = {
        type: 'image',
        urls: sourceNode.data.sourceImages
      }
    }
    // 2. 如果源节点有输出结果，直接传递
    else if (sourceNode.data.output) {
      inheritedData = sourceNode.data.output
    }
    // 3. 文本节点传递文本内容
    else if ((sourceNode.type === 'text-input' || sourceNode.type === 'text') && sourceNode.data.text) {
      inheritedData = {
        type: 'text',
        content: sourceNode.data.text
      }
    }
    // 4. 图片节点传递上传的图片
    else if ((sourceNode.type === 'image-input' || sourceNode.type === 'image') && 
             (sourceNode.data.sourceImages?.length || sourceNode.data.images?.length)) {
      inheritedData = {
        type: 'image',
        urls: sourceNode.data.sourceImages || sourceNode.data.images
      }
    }
    // 5. 视频节点传递视频
    else if ((sourceNode.type === 'video-input' || sourceNode.type === 'video') && sourceNode.data.sourceVideo) {
      inheritedData = {
        type: 'video',
        url: sourceNode.data.sourceVideo
      }
    }
    
    // ========== Storyboard 图片填充 ==========
    // 从源节点提取第一张图片 URL 的通用逻辑
    if (targetNode.type === 'storyboard') {
      let pickedUrl = getNodeImageUrlForPropagation(sourceNode)

      if (!pickedUrl && inheritedData?.type === 'image') {
        pickedUrl = inheritedData.urls?.[0] || inheritedData.url || null
      } else if (typeof inheritedData?.url === 'string') {
        pickedUrl = inheritedData.url
      } else if (Array.isArray(inheritedData?.urls) && inheritedData.urls.length > 0) {
        pickedUrl = inheritedData.urls[0]
      }

      if (pickedUrl) {
        const nextImages = Array.isArray(targetNode.data.images)
          ? [...targetNode.data.images]
          : []

        // 确定目标格子索引
        let idx = -1
        if (typeof targetHandle === 'string' && targetHandle.startsWith('input-')) {
          // 格子级连线：填入指定格子
          idx = Number(targetHandle.slice('input-'.length))
        }
        if (!Number.isFinite(idx) || idx < 0) {
          // 节点级连线（input）或无效索引：填入第一个空格子
          idx = nextImages.findIndex(cell => cell === null || cell === undefined)
          if (idx === -1) {
            // 所有格子都满了，追加到末尾
            idx = nextImages.length
          }
        }

        while (nextImages.length <= idx) nextImages.push(null)
        nextImages[idx] = pickedUrl

        // 如果原始连线使用的是通用 'input' handle，将其升级为格子级 'input-{idx}'
        // 这样 clearCell 删除图片时能正确找到并断开对应连线
        const cellHandle = `input-${idx}`
        if (targetHandle !== cellHandle) {
          const edgeToUpdate = edges.value.find(
            e => e.source === sourceId && e.target === targetId && e.targetHandle === (targetHandle || 'input')
          )
          if (edgeToUpdate) {
            edgeToUpdate.targetHandle = cellHandle
            // 同步更新 edge ID 以包含格子信息
            edgeToUpdate.id = `e-${sourceId}-${targetId}-${cellHandle}`
          }
        }

        updateNodeData(targetId, {
          images: nextImages,
          inheritedFrom: sourceId,
          inheritedData,
          hasUpstream: true
        }, { skipStoryboardBindingSync: true })
        return
      }
    }

    // ========== 图像→文本节点：自动切换为图片反推预设 ==========
    const isImageSource = ['image-input', 'image', 'image-gen', 'text-to-image', 'image-to-image'].includes(sourceNode.type)
    const isTextTarget = targetNode.type === 'text-input' || targetNode.type === 'text'
    const autoPresetData = (isImageSource && isTextTarget) ? { autoPreset: 'image-describe' } : {}

    // ========== 默认连接数据传递 ==========
    if (inheritedData) {
      updateNodeData(targetId, {
        inheritedFrom: sourceId,
        inheritedData: inheritedData,
        hasUpstream: true,
        ...autoPresetData
      })
    } else {
      updateNodeData(targetId, {
        inheritedFrom: sourceId,
        hasUpstream: true,
        ...autoPresetData
      })
    }
  }

  function syncOutgoingStoryboardBindings(sourceId) {
    const sourceNode = nodes.value.find(n => n.id === sourceId)
    if (!sourceNode) return

    const outgoingStoryboardEdges = edges.value.filter(edge => {
      const targetNode = nodes.value.find(n => n.id === edge.target)
      return targetNode?.type === 'storyboard'
    })

    outgoingStoryboardEdges
      .filter(edge => edge.source === sourceId)
      .forEach(edge => {
        propagateData(edge.source, edge.target, edge.targetHandle)
      })
  }
  
  // ========== 历史记录操作（撤销/重做） ==========
  
  /**
   * 🔧 清理节点数据用于历史记录（移除大型 base64 数据减少内存）
   */
  function cleanNodeForHistory(node) {
    const cleaned = { ...node }
    // Vue Flow 运行时字段（选中、拖动、测量）不是用户操作，不进入撤销历史
    for (const key of HISTORY_TRANSIENT_NODE_KEYS) delete cleaned[key]
    if (cleaned.data) {
      cleaned.data = { ...cleaned.data }
      // 移除可能很大的 base64 图片数据，只保留 URL 引用
      if (cleaned.data.sourceImages) {
        cleaned.data.sourceImages = cleaned.data.sourceImages.filter(url => 
          typeof url === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')
        )
      }
      // 清理 output 中的大数据
      if (cleaned.data.output) {
        cleaned.data.output = { ...cleaned.data.output }
        if (cleaned.data.output.urls) {
          cleaned.data.output.urls = cleaned.data.output.urls.filter(url =>
            typeof url === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')
          )
        }
      }
      // 移除临时大数据字段
      delete cleaned.data.imageData
      delete cleaned.data.base64
      delete cleaned.data.previewData
    }
    return cleaned
  }

  /**
   * 保存当前状态到历史记录
   * 🔧 优化：添加节流和数据清理，减少内存占用
   * 🔧 大画布优化：节点越多，历史越少，节流越长
   */
  function saveHistory(options = {}) {
    const { force = false } = options
    // 如果正在执行历史操作，不保存
    if (isHistoryAction.value) return
    
    const nodeCount = nodes.value.length
    
    // 🔧 大画布性能优化：节点越多，节流时间越长
    let dynamicThrottle = HISTORY_THROTTLE_MS
    if (nodeCount > 500) {
      dynamicThrottle = 3000  // minimal: 3 秒节流
    } else if (nodeCount > 200) {
      dynamicThrottle = 2000  // reduced: 2 秒节流
    } else if (nodeCount > 50) {
      dynamicThrottle = 1000  // optimized: 1 秒节流
    } else if (nodeCount > 30) {
      dynamicThrottle = 800   // 30-50 节点：800ms 节流
    }
    
    // 🔧 节流：避免频繁保存历史
    const now = Date.now()
    if (!force && now - lastHistorySaveTime < dynamicThrottle) {
      return
    }
    lastHistorySaveTime = now
    
    // 🔧 节点过多时大幅减少历史记录数量
    let effectiveMaxHistory = maxHistoryLength
    if (nodeCount > 500) {
      effectiveMaxHistory = 3   // minimal: 只保留 3 条历史
    } else if (nodeCount > 200) {
      effectiveMaxHistory = 5   // reduced: 保留 5 条
    } else if (nodeCount > 50) {
      effectiveMaxHistory = 10  // optimized: 保留 10 条
    } else if (nodeCount > 30) {
      effectiveMaxHistory = 15  // 30-50 节点：保留 15 条
    }
    
    // 🔧 清理节点数据（移除大型 base64），🚀 JSON 深拷贝后走 op-based 历史栈：只存 diff
    opHistory.record(buildHistorySnapshot())
    opHistory.trim(effectiveMaxHistory)
    syncHistoryRefs()
  }

  function buildHistorySnapshot() {
    const cleanedNodes = nodes.value.map(node => cleanNodeForHistory(toRaw(node)))
    return {
      nodes: JSON.parse(JSON.stringify(cleanedNodes)),
      edges: JSON.parse(JSON.stringify(toRaw(edges.value)))
    }
  }

  function cancelLatestHistory() {
    const cancelled = opHistory.cancelLatest(buildHistorySnapshot())
    syncHistoryRefs()
    return cancelled
  }

  function applyHistoryState(state) {
    const restoredNodes = sanitizeNodesForHistoryRestore(state.nodes)
    nodes.value = restoredNodes
    edges.value = state.edges
    syncNodeGroupsFromVisibleNodes()
    // 以实际恢复后的状态作为新基线，避免清洗差异在下次撤销时变成一步"空撤销"
    return { nodes: restoredNodes, edges: state.edges }
  }

  /**
   * 撤销（op-based）
   * 历史是在改动之前保存的，撤销时把当前画面传入，最近一次改动会先单独入栈，
   * 保证每次 Ctrl+Z 只撤销一步。
   */
  function undo() {
    if (isHistoryAction.value) return

    isHistoryAction.value = true
    opHistory.undo(applyHistoryState, buildHistorySnapshot())
    syncHistoryRefs()
    isHistoryAction.value = false
  }

  /**
   * 重做（op-based）
   */
  function redo() {
    if (!opHistory.canRedo) return

    isHistoryAction.value = true
    opHistory.redo(applyHistoryState)
    syncHistoryRefs()
    isHistoryAction.value = false
  }

  /**
   * 🔧 裁剪历史记录（释放内存，保留最近N个操作）
   * @param {number} keepCount - 保留的历史记录数量，默认5个
   */
  function trimHistory(keepCount = 5) {
    const removed = opHistory.trim(keepCount)
    syncHistoryRefs()
    if (removed > 0) {
      console.log(`[Canvas Store] 历史记录已裁剪: 删除 ${removed} 条，保留最近 ${keepCount} 条`)
    } else {
      console.log(`[Canvas Store] 历史记录数量 (${opHistory.length}) 未超过保留数量 (${keepCount})，无需裁剪`)
    }
  }

  /**
   * 🔧 清空历史记录（完全清空，释放所有内存）
   */
  function clearHistory() {
    opHistory.clear()
    syncHistoryRefs()
    console.log('[Canvas Store] 历史记录已完全清空，释放内存')
  }

  /**
   * 🔧 获取内存使用估算（用于调试和监控）
   */
  function getMemoryStats() {
    const nodesSize = JSON.stringify(nodes.value).length
    const edgesSize = JSON.stringify(edges.value).length
    // 🚀 op-based 历史栈仅存 diff，用 diff 条数 × 平均节点尺寸近似估算
    const opStats = opHistory.getStats()
    const avgNodeBytes = nodes.value.length > 0 ? nodesSize / nodes.value.length : 0
    const historySize = Math.round(opStats.totalDiffSize * avgNodeBytes)
    const clipboardSize = clipboard.value ? JSON.stringify(clipboard.value).length : 0

    return {
      nodeCount: nodes.value.length,
      edgeCount: edges.value.length,
      historyCount: opStats.length,
      estimatedMemoryKB: Math.round((nodesSize + edgesSize + historySize + clipboardSize) / 1024),
      breakdown: {
        nodesKB: Math.round(nodesSize / 1024),
        edgesKB: Math.round(edgesSize / 1024),
        historyKB: Math.round(historySize / 1024),
        clipboardKB: Math.round(clipboardSize / 1024)
      }
    }
  }

  // 🔧 节点数量阈值警告（降低阈值以提前警告用户，保证70-100节点时的流畅性）
  const NODE_WARNING_THRESHOLD = 50   // 50节点时开始警告
  const NODE_CRITICAL_THRESHOLD = 100 // 100节点时进入危险区域
  
  // ========== 剪贴板操作 ==========
  
  /**
   * 复制选中的节点
   */
  function copySelectedNodes() {
    const nodesToCopy = []
    const edgesToCopy = []
    const upstreamEdges = []
    
    if (selectedNodeIds.value.length > 0) {
      nodesToCopy.push(...nodes.value.filter(n => selectedNodeIds.value.includes(n.id)))
    } else if (selectedNodeId.value) {
      const node = nodes.value.find(n => n.id === selectedNodeId.value)
      if (node) nodesToCopy.push(node)
    }
    
    if (nodesToCopy.length === 0) return
    
    const nodeIds = nodesToCopy.map(n => n.id)

    for (const e of edges.value) {
      if (nodeIds.includes(e.source) && nodeIds.includes(e.target)) {
        edgesToCopy.push(e)
      } else if (nodeIds.includes(e.target) && !nodeIds.includes(e.source)) {
        upstreamEdges.push(e)
      }
    }
    
    clipboard.value = {
      nodes: JSON.parse(JSON.stringify(nodesToCopy)),
      edges: JSON.parse(JSON.stringify(edgesToCopy)),
      upstreamEdges: JSON.parse(JSON.stringify(upstreamEdges))
    }
    
    console.log(`[Canvas] 已复制 ${nodesToCopy.length} 个节点，${upstreamEdges.length} 条上游连线`)
  }
  
  /**
   * 重置节点 data 中的生成状态，保留所有内容、参数和已有图片
   * 粘贴的节点始终为 idle 状态，但完整保留复制时刻的所有数据
   */
  function cleanNodeDataForPaste(data, nodeType) {
    const commonResets = {
      status: 'idle',
      error: null,
      progress: null,
      executeTriggered: false,
      triggeredByGroup: false,
    }

    const imageTypes = ['image', 'image-input', 'text-to-image', 'image-to-image', 'image-batch']
    const videoTypes = ['video', 'video-input', 'text-to-video', 'image-to-video', 'video-to-video']
    const audioTypes = ['audio', 'audio-input']

    let extraResets = {}

    if (imageTypes.includes(nodeType)) {
      extraResets = {
        isUploading: false,
        uploadFailed: false,
        _dataLost: false,
        _lostReason: null,
        stackedNodeIds: null,
        isStackParent: false,
        isStackedNode: false,
        stackIndex: null,
        parentNodeId: null,
        multiangleTaskId: null,
        needsFrameExtraction: false,
      }
    } else if (videoTypes.includes(nodeType)) {
      extraResets = {
        taskId: null,
        soraTaskId: null,
        _failedTaskId: null,
        pointsCost: null,
        localFile: null,
      }
    } else if (audioTypes.includes(nodeType)) {
      extraResets = {
        isUploading: false,
        uploadFailed: false,
        _dataLost: false,
        _lostReason: null,
        taskIds: null,
      }
    }

    Object.assign(data, commonResets, extraResets)
    return data
  }

  /**
   * 清理“生成中再次提交”复制节点的结果态。
   * 保留提示词、模型、尺寸、参考媒体等参数，只移除旧输出和任务状态。
   */
  function cleanNodeDataForProcessingDuplicate(data, nodeType) {
    cleanNodeDataForPaste(data, nodeType)

    const outputResets = {
      status: 'idle',
      output: null,
      error: null,
      progress: null,
      taskId: null,
      taskIds: null,
      soraTaskId: null,
      processingStartedAt: null
    }

    const imageTypes = ['image', 'image-input', 'text-to-image', 'image-to-image', 'image-batch']
    const videoTypes = ['video', 'video-input', 'text-to-video', 'image-to-video', 'video-to-video']
    const audioTypes = ['audio', 'audio-input']
    const textTypes = ['text', 'text-input', 'llm', 'llm-prompt-enhance', 'llm-image-describe', 'llm-content-expand']

    if (imageTypes.includes(nodeType)) {
      Object.assign(outputResets, {
        generatedImage: null,
        imageUrl: null
      })
    } else if (videoTypes.includes(nodeType)) {
      Object.assign(outputResets, {
        videoUrl: null
      })
    } else if (audioTypes.includes(nodeType)) {
      Object.assign(outputResets, {
        audioUrl: null,
        audioData: null
      })
    } else if (textTypes.includes(nodeType)) {
      Object.assign(outputResets, {
        llmResponse: ''
      })
    }

    Object.assign(data, outputResets)
    return data
  }

  /**
   * 生成中再次提交时复制当前节点，并且只复制入边。
   * 出边不复制，避免新任务完成后意外推动原有下游流程。
   */
  function duplicateNodeWithIncomingEdges(nodeId, options = {}) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (!node) return null

    if (!options.skipHistory) {
      saveHistory({ force: true })
    }
    markCurrentTabChanged()

    const offset = options.offset || { x: 40, y: 40 }
    const newNode = {
      ...cloneNodeDataValue(node),
      id: options.id || generateId(),
      position: {
        x: node.position.x + offset.x,
        y: node.position.y + offset.y
      },
      selected: false
    }

    if (newNode.data && !options.preserveResults) {
      cleanNodeDataForProcessingDuplicate(newNode.data, node.type)
    }

    nodes.value.push(newNode)

    const incomingEdges = edges.value.filter(e => e.target === nodeId)
    for (const edge of incomingEdges) {
      addEdge({
        ...cloneNodeDataValue(edge),
        id: `${edge.id || `e-${edge.source}-${edge.target}`}-${newNode.id}`,
        target: newNode.id
      })
    }

    selectedNodeId.value = newNode.id
    selectedNodeIds.value = [newNode.id]

    return newNode
  }

  /**
   * 粘贴节点
   * @param {Object} position - 粘贴位置（画布坐标）
   */
  function pasteNodes(position = null) {
    if (!clipboard.value) return
    
    saveHistory({ force: true })
    
    const { nodes: copiedNodes, edges: copiedEdges, upstreamEdges: copiedUpstream = [] } = clipboard.value
    const idMap = {}
    
    let offsetX = 50
    let offsetY = 50
    
    if (position && copiedNodes.length > 0) {
      const centerX = copiedNodes.reduce((sum, n) => sum + n.position.x, 0) / copiedNodes.length
      const centerY = copiedNodes.reduce((sum, n) => sum + n.position.y, 0) / copiedNodes.length
      offsetX = position.x - centerX
      offsetY = position.y - centerY
    }
    
    const newNodes = copiedNodes.map(node => {
      const newId = generateId()
      idMap[node.id] = newId
      
      const newNode = {
        ...JSON.parse(JSON.stringify(node)),
        id: newId,
        position: {
          x: node.position.x + offsetX,
          y: node.position.y + offsetY
        }
      }

      if (newNode.data) {
        cleanNodeDataForPaste(newNode.data, node.type)
      }

      return newNode
    })
    
    const newEdges = copiedEdges.map(edge => ({
      ...JSON.parse(JSON.stringify(edge)),
      id: `e-${idMap[edge.source]}-${idMap[edge.target]}`,
      source: idMap[edge.source],
      target: idMap[edge.target]
    }))

    // 上游连线：源节点仍存在于画布上时，自动连接到新粘贴的节点
    const existingNodeIds = new Set(nodes.value.map(n => n.id))
    for (const edge of copiedUpstream) {
      if (existingNodeIds.has(edge.source) && idMap[edge.target]) {
        newEdges.push({
          ...JSON.parse(JSON.stringify(edge)),
          id: `e-${edge.source}-${idMap[edge.target]}`,
          target: idMap[edge.target]
        })
      }
    }
    
    const pastedNodeIds = syncPastedNodeSelection({
      existingNodes: nodes.value,
      pastedNodes: newNodes
    })

    nodes.value.push(...newNodes)
    edges.value.push(...newEdges)
    
    selectedNodeIds.value = pastedNodeIds
    selectedNodeId.value = pastedNodeIds[0] || null
    
    console.log(`[Canvas] 已粘贴 ${newNodes.length} 个节点`)
  }
  
  /**
   * 全选节点
   */
  function selectAllNodes() {
    nodes.value.forEach(n => {
      n.selected = true
    })
    selectedNodeIds.value = nodes.value.map(n => n.id)
    if (nodes.value.length > 0) {
      selectedNodeId.value = nodes.value[0].id
    }
  }
  
  /**
   * 更新多选节点列表
   */
  function setSelectedNodeIds(ids) {
    const selectedIds = new Set(ids)
    nodes.value.forEach(node => {
      node.selected = selectedIds.has(node.id)
    })
    selectedNodeIds.value = ids
  }
  
  // ========== UI 操作 ==========
  
  /**
   * 打开节点选择器
   * @param {Object} position - 屏幕坐标 {x, y}
   * @param {String} trigger - 触发来源 'toolbar' | 'canvas' | 'node'
   * @param {String} nodeId - 触发节点ID
   * @param {Object} flowPosition - 画布坐标 {x, y} (可选，用于在特定位置创建节点)
   * @param {Object} pendingConn - 待连接信息 (可选，用于显示虚拟连线)
   */
  function openNodeSelector(position, trigger = 'canvas', nodeId = null, flowPosition = null, pendingConn = null) {
    console.log('[Store] openNodeSelector', { position, trigger, nodeId, flowPosition, hasPendingConn: !!pendingConn })
    nodeSelectorPosition.value = position
    nodeSelectorTrigger.value = trigger
    triggerNodeId.value = nodeId
    nodeSelectorFlowPosition.value = flowPosition
    isNodeSelectorOpen.value = true

    // 设置待连接信息（用于渲染虚拟连线）
    if (pendingConn) {
      pendingConnection.value = pendingConn
    }
  }

  /**
   * 关闭节点选择器
   */
  function closeNodeSelector() {
    console.log('[Store] closeNodeSelector', { wasOpen: isNodeSelectorOpen.value, triggerNodeId: triggerNodeId.value, stack: new Error().stack?.split('\n').slice(1, 4).join(' <- ') })
    isNodeSelectorOpen.value = false
    triggerNodeId.value = null
    nodeSelectorFlowPosition.value = null
    pendingMultiConnectSourceIds.value = null // 关闭选择器即放弃未消费的多选补连
    pendingConnection.value = null // 清除待连接连线
  }
  
  /**
   * 设置待连接的连线（用于显示虚拟连线）
   */
  function setPendingConnection(conn) {
    pendingConnection.value = conn
  }
  
  /**
   * 清除待连接的连线
   */
  function clearPendingConnection() {
    pendingConnection.value = null
  }
  
  // ========== 拖拽连线操作 ==========
  
  /**
   * 开始拖拽连线
   * @param {String} nodeId - 源节点ID
   * @param {String} handleId - 源端口ID（默认 'output'）
   * @param {Object} startPosition - 起始位置（画布坐标）
   * @param {Array<String>|null} extraSourceIds - 多选批量连线时的全部源节点ID（仅多选时传入）
   * @param {'forward'|'reverse'} direction - reverse 表示从节点左侧输入拖出，松开时连接对方的输出
   */
  function startDragConnection(nodeId, handleId = 'output', startPosition, extraSourceIds = null, direction = 'forward') {
    // 重要：先设置位置和源节点信息，再设置 isDraggingConnection
    // 因为 CanvasBoard 的 watch 会在 isDraggingConnection 变化时读取 dragConnectionStartPosition
    dragConnectionSource.value = { nodeId, handleId }
    dragConnectionDirection.value = direction === 'reverse' ? 'reverse' : 'forward'
    dragConnectionSourceIds.value = Array.isArray(extraSourceIds) && extraSourceIds.length > 1 ? extraSourceIds : null
    pendingMultiConnectSourceIds.value = null // 新的拖拽取代旧的待补连状态
    dragConnectionStartPosition.value = startPosition  // 保存起始位置（+号按钮位置）
    dragConnectionPosition.value = startPosition  // 初始位置也设置为起始位置
    isDraggingConnection.value = true  // 最后设置，触发 watch
    console.log('[Store] 开始拖拽连线', { nodeId, handleId, startPosition, multiSourceCount: dragConnectionSourceIds.value?.length || 1 })
  }
  
  /**
   * 更新拖拽连线位置
   * @param {Object} position - 当前位置（画布坐标）
   */
  function updateDragConnectionPosition(position) {
    if (isDraggingConnection.value) {
      dragConnectionPosition.value = position
    }
  }
  
  /**
   * 结束拖拽连线
   * @param {Object|null} targetNode - 目标节点（如果连接到节点）
   * @param {Object} endPosition - 结束位置（画布坐标）
   * @param {Object} screenPosition - 屏幕坐标（用于显示选择器）
   * @param {string|null} targetHandleId - 目标端口ID（如 'input-3'，用于 Storyboard 格子级连线）
   * @returns {Boolean} - 是否成功连接到节点
   */
  function endDragConnection(targetNode, endPosition, screenPosition, targetHandleId = null) {
    if (!isDraggingConnection.value || !dragConnectionSource.value) {
      isDraggingConnection.value = false
      dragConnectionSource.value = null
      return false
    }
    
    const sourceNodeId = dragConnectionSource.value.nodeId
    const sourceHandleId = dragConnectionSource.value.handleId

    if (dragConnectionDirection.value === 'reverse') {
      return endReverseDragConnection(sourceNodeId, sourceHandleId, targetNode, endPosition, screenPosition)
    }
    
    if (targetNode && targetNode.id !== sourceNodeId) {
      // 成功连接到另一个节点
      // Storyboard 格子级连线：使用传入的 targetHandleId（如 'input-3'）
      const finalTargetHandle = targetHandleId || 'input'
      addEdge({
        source: sourceNodeId,
        target: targetNode.id,
        sourceHandle: sourceHandleId,
        targetHandle: finalTargetHandle
      })
      console.log('[Store] 拖拽连线成功', sourceNodeId, '->', targetNode.id, 'handle:', finalTargetHandle)

      // 多选批量连线：把其余选中的源节点一起连到目标节点
      const multiSourceIds = dragConnectionSourceIds.value
      if (Array.isArray(multiSourceIds) && multiSourceIds.length > 0) {
        // Storyboard 格子级输入同一 targetHandle 只保留一条入边，多源会互相覆盖，故只连主源
        const cellLevelTarget = typeof finalTargetHandle === 'string' && finalTargetHandle.startsWith('input-')
        const extraSourceIds = resolveMultiConnectExtraSourceIds({
          sourceIds: multiSourceIds,
          primarySourceId: sourceNodeId,
          nodes: nodes.value,
          targetNode,
          cellLevelTarget
        })
        for (const extraId of extraSourceIds) {
          addEdge({
            source: extraId,
            target: targetNode.id,
            sourceHandle: sourceHandleId,
            targetHandle: 'input'
          })
        }
        console.log('[Store] 多选批量连线完成', {
          targetNodeId: targetNode.id,
          primarySourceId: sourceNodeId,
          extraSourceIds,
          cellLevelTarget
        })
      }

      // 清理状态
      isDraggingConnection.value = false
      dragConnectionSource.value = null
      dragConnectionSourceIds.value = null
      dragConnectionStartPosition.value = { x: 0, y: 0 }
      dragConnectionPosition.value = { x: 0, y: 0 }
      return true
    } else {
      // 没有连接到节点，打开节点选择器
      console.log('[Store] 拖拽连线到空白处，打开节点选择器', { sourceNodeId, endPosition, screenPosition })

      // 多选批量连线：源节点列表留给选择器创建下游节点后补连
      if (Array.isArray(dragConnectionSourceIds.value) && dragConnectionSourceIds.value.length > 0) {
        pendingMultiConnectSourceIds.value = dragConnectionSourceIds.value
      }

      // 设置待连接信息
      const pendingConn = {
        sourceNodeId,
        sourceHandleId,
        sourcePosition: dragConnectionStartPosition.value,
        targetPosition: endPosition
      }

      // 设置防止选择器被立即关闭的标志
      preventSelectorClose.value = true

      // 打开节点选择器
      openNodeSelector(
        screenPosition,
        'node',
        sourceNodeId,
        endPosition,
        pendingConn
      )

      // 延迟后重置标志
      setTimeout(() => {
        preventSelectorClose.value = false
      }, 300)

      // 清理拖拽状态（但保留 pendingConnection）
      isDraggingConnection.value = false
      dragConnectionSource.value = null
      dragConnectionSourceIds.value = null
      dragConnectionStartPosition.value = { x: 0, y: 0 }
      dragConnectionPosition.value = { x: 0, y: 0 }
      return false
    }
  }

  /**
   * 结束从左侧输入拖出的反向连线：落在其他节点上则由对方输出连入当前节点，
   * 落在空白处则打开左侧推荐节点选择器（新节点作为上游）
   */
  function endReverseDragConnection(draggingNodeId, draggingHandleId, targetNode, endPosition, screenPosition) {
    const startPosition = dragConnectionStartPosition.value
    let connected = false

    if (targetNode && targetNode.id !== draggingNodeId) {
      addEdge(buildDragConnectionEdge({
        direction: 'reverse',
        draggingNodeId,
        draggingHandleId,
        otherNodeId: targetNode.id
      }))
      console.log('[Store] 反向拖拽连线成功', targetNode.id, '->', draggingNodeId)
      connected = true
    } else {
      preventSelectorClose.value = true
      // 虚拟连线从落点（新上游节点的输出）指向当前节点左侧 + 号
      openNodeSelector(screenPosition, 'node-left-drag', draggingNodeId, endPosition, {
        sourceNodeId: draggingNodeId,
        sourceHandleId: draggingHandleId,
        sourcePosition: endPosition,
        targetPosition: startPosition,
        direction: 'reverse'
      })
      setTimeout(() => {
        preventSelectorClose.value = false
      }, 300)
    }

    isDraggingConnection.value = false
    dragConnectionSource.value = null
    dragConnectionSourceIds.value = null
    dragConnectionDirection.value = 'forward'
    dragConnectionStartPosition.value = { x: 0, y: 0 }
    dragConnectionPosition.value = { x: 0, y: 0 }
    return connected
  }

  /**
   * 取消拖拽连线
   */
  function cancelDragConnection() {
    isDraggingConnection.value = false
    dragConnectionSource.value = null
    dragConnectionSourceIds.value = null
    dragConnectionDirection.value = 'forward'
    pendingMultiConnectSourceIds.value = null
    dragConnectionStartPosition.value = { x: 0, y: 0 }
    dragConnectionPosition.value = { x: 0, y: 0 }
    console.log('[Store] 取消拖拽连线')
  }
  
  /**
   * 打开节点右键菜单
   */
  function openContextMenu(position, node) {
    contextMenuPosition.value = position
    contextMenuTargetNode.value = node
    isContextMenuOpen.value = true
    // 关闭画布右键菜单
    isCanvasContextMenuOpen.value = false
  }
  
  /**
   * 关闭节点右键菜单
   */
  function closeContextMenu() {
    isContextMenuOpen.value = false
    contextMenuTargetNode.value = null
  }
  
  /**
   * 打开画布右键菜单（空白区域）
   */
  function openCanvasContextMenu(position) {
    canvasContextMenuPosition.value = position
    isCanvasContextMenuOpen.value = true
    // 关闭节点右键菜单
    isContextMenuOpen.value = false
  }
  
  /**
   * 关闭画布右键菜单
   */
  function closeCanvasContextMenu() {
    isCanvasContextMenuOpen.value = false
  }
  
  /**
   * 关闭所有右键菜单
   */
  function closeAllContextMenus() {
    closeContextMenu()
    closeCanvasContextMenu()
  }
  
  // ========== 图片编辑模式操作 ==========
  
  /**
   * 进入图片编辑模式
   * @param {String} nodeId - 要编辑的节点ID
   * @param {String} tool - 编辑工具类型: 'repaint' | 'erase' | 'crop' | 'annotate' | 'enhance' | 'cutout' | 'expand'
   */
  function enterEditMode(nodeId, tool) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (!node) {
      console.warn('[Canvas] 无法进入编辑模式：节点不存在', nodeId)
      return false
    }
    
    // 保存当前视口状态（用于退出时恢复）
    editModeViewport.value = { ...viewport.value }
    
    // 设置编辑状态
    editingNodeId.value = nodeId
    editTool.value = tool
    
    // 选中该节点
    selectNode(nodeId)
    
    console.log('[Canvas] 进入编辑模式', { nodeId, tool })
    return true
  }
  
  /**
   * 退出图片编辑模式
   * @param {Boolean} restoreViewport - 是否恢复之前的视口状态
   */
  function exitEditMode(restoreViewport = true) {
    if (!editingNodeId.value) return
    
    console.log('[Canvas] 退出编辑模式', editingNodeId.value)
    
    // 恢复视口状态
    if (restoreViewport && editModeViewport.value) {
      viewport.value = { ...editModeViewport.value }
    }
    
    // 清除编辑状态
    editingNodeId.value = null
    editTool.value = null
    editModeViewport.value = null
  }
  
  /**
   * 切换编辑工具
   * @param {String} tool - 新的编辑工具
   */
  function switchEditTool(tool) {
    if (!editingNodeId.value) return
    editTool.value = tool
    console.log('[Canvas] 切换编辑工具', tool)
  }
  
  /**
   * 检查是否处于编辑模式
   */
  const isInEditMode = computed(() => editingNodeId.value !== null)
  
  /**
   * 更新视口
   */
  function updateViewport(newViewport) {
    viewport.value = newViewport
  }
  
  // ========== 工作流操作 ==========
  
  /**
   * 清空画布
   */
  function clearCanvas() {
    nodes.value = []
    edges.value = []
    selectedNodeId.value = null
    selectedEdgeId.value = null
  }
  
  /**
   * 创建骨架节点（剥离媒体数据，加快首次渲染）
   * 复用于 loadWorkflow 和 createTab
   */
  function safeDeepClone(obj) {
    try {
      return JSON.parse(JSON.stringify(obj))
    } catch (e) {
      console.error('[Canvas] 深拷贝失败:', e)
      return {}
    }
  }

  /**
   * 清理节点中 Vue Flow 运行时注入的内部属性，避免加载时状态冲突
   */
  function cleanVueFlowNodeProps(node) {
    const internalKeys = [
      'dimensions', 'computedPosition', 'handleBounds', 'initialized',
      'isParent', 'dragging', 'resizing', 'selected', 'events'
    ]
    for (const key of internalKeys) {
      delete node[key]
    }
    if (node.style && typeof node.style === 'object' && Object.keys(node.style).length === 0) {
      delete node.style
    }
    if (node.zIndex === undefined || node.zIndex === 0) {
      delete node.zIndex
    }
    return node
  }

  function createSkeletonNodes(rawNodes) {
    return rawNodes
      .filter(node => {
        // 过滤掉已标记为数据丢失的节点
        if (node.data?._dataLost) {
          console.log(`[Canvas] 移除数据丢失节点: ${node.id} (${node.data._lostReason || '上传未完成'})`)
          return false
        }
        // 过滤掉仍在上传中但没有有效媒体的节点
        if (node.data?.isUploading) {
          const hasValidMedia = (node.data.sourceImages?.some(u => u && !u.startsWith('blob:') && !u.startsWith('data:'))) ||
            (node.data.output?.url && !node.data.output.url.startsWith('blob:')) ||
            (node.data.output?.urls?.some(u => u && !u.startsWith('blob:'))) ||
            (node.data.audioUrl && !node.data.audioUrl.startsWith('blob:')) ||
            (node.data.sourceVideo && !node.data.sourceVideo.startsWith('blob:'))
          if (!hasValidMedia) {
            console.log(`[Canvas] 移除上传未完成节点: ${node.id}`)
            return false
          }
        }
        return true
      })
      .map(node => {
        const skeletonNode = cleanVueFlowNodeProps(safeDeepClone(node))
      
        if (skeletonNode.data) {
          delete skeletonNode.data.isUploading
          delete skeletonNode.data.uploadFailed
          delete skeletonNode.data.uploadError
          delete skeletonNode.data._dataLost
          delete skeletonNode.data._lostReason
        }
      
        const hasMediaData = skeletonNode.data && (
          skeletonNode.data.sourceImages?.length > 0 ||
          skeletonNode.data.output?.url ||
          skeletonNode.data.output?.urls?.length > 0
        )
      
        if (hasMediaData) {
          skeletonNode.data._mediaLoading = true
          skeletonNode.data._originalMedia = {
            sourceImages: skeletonNode.data.sourceImages,
            output: skeletonNode.data.output
          }
          skeletonNode.data.sourceImages = []
          if (skeletonNode.data.output) {
            skeletonNode.data.output = { ...skeletonNode.data.output, url: null, urls: [] }
          }
        }
      
        return skeletonNode
      })
  }

  /**
   * 清理 edges 中 Vue Flow 运行时注入的内部属性，避免加载时状态冲突
   */
  function cleanEdges(rawEdges) {
    return rawEdges.map(edge => {
      const cleaned = safeDeepClone(edge)
      const internalKeys = [
        'sourceNode', 'targetNode', 'sourceX', 'sourceY',
        'targetX', 'targetY', 'events', 'selected'
      ]
      for (const key of internalKeys) {
        delete cleaned[key]
      }
      if (cleaned.style && typeof cleaned.style === 'object' && Object.keys(cleaned.style).length === 0) {
        delete cleaned.style
      }
      return cleaned
    })
  }

  /**
   * 异步分批恢复节点的媒体数据
   * 在骨架渲染后调用，避免大量媒体数据一次性加载导致卡顿
   */
  function asyncRestoreMedia() {
    const nodesWithMedia = nodes.value.filter(n => n.data?._mediaLoading)
    if (nodesWithMedia.length === 0) return
    
    const loadMediaBatch = (startIndex) => {
      const batchSize = 5
      const endIndex = Math.min(startIndex + batchSize, nodesWithMedia.length)
      
      for (let i = startIndex; i < endIndex; i++) {
        const node = nodesWithMedia[i]
        const targetNode = nodes.value.find(n => n.id === node.id)
        if (targetNode && node.data._originalMedia) {
          const isRegenerating = ['processing', 'pending'].includes(String(targetNode.data?.status || '').toLowerCase())
          Object.assign(targetNode.data, {
            sourceImages: node.data._originalMedia.sourceImages || [],
            ...(!isRegenerating ? { output: node.data._originalMedia.output || targetNode.data.output } : {}),
            _mediaLoading: false
          })
          delete targetNode.data._originalMedia
        }
      }
      
      if (endIndex < nodesWithMedia.length) {
        requestAnimationFrame(() => {
          setTimeout(() => loadMediaBatch(endIndex), 150)
        })
      }
    }
    
    requestAnimationFrame(() => {
      setTimeout(() => loadMediaBatch(0), 200)
    })
  }

  /**
   * 加载工作流（优化版：骨架先行，媒体异步加载）
   * 策略：先显示节点结构，然后异步加载图片/视频，提升流畅度
   */
  function loadWorkflow(workflow) {
    const workflowNodes = workflow.nodes || []
    const workflowEdges = workflow.edges || []
    
    const skeletonNodes = createSkeletonNodes(workflowNodes)
    const skeletonNodeIds = new Set(skeletonNodes.map(n => n.id))
    
    nodes.value = skeletonNodes
    edges.value = cleanEdges(workflowEdges).filter(e =>
      skeletonNodeIds.has(e.source) && skeletonNodeIds.has(e.target)
    )
    if (workflow.viewport) {
      viewport.value = workflow.viewport
    }

    const restoredGroups = skeletonNodes
      .filter(n => n.type === 'group' && n.data?.nodeIds?.length)
      .map(n => ({
        id: n.id,
        name: n.data.groupName || '新建组',
        nodeIds: [...n.data.nodeIds],
        color: n.data.groupColor || 'rgba(100, 116, 139, 0.08)',
        borderColor: n.data.borderColor || 'rgba(100, 116, 139, 0.25)'
      }))
    if (restoredGroups.length) {
      nodeGroups.value = restoredGroups
      console.log(`[Canvas Store] 已从工作流恢复 ${restoredGroups.length} 个编组`)
    }
    
    asyncRestoreMedia()
  }

  /**
   * Phase 2.4 — 增量加载入口
   *
   * 传入 manifest（来自 GET /workflows/:id/manifest），立刻把 Shell 节点喂进 store，
   * 之后 store 外部（CanvasBoard）按视口调用 ensureNodesData(ids) 拉详细 data。
   *
   * 不替换 loadWorkflow（旧路径保留为兜底）。manifest 里的字段约定：
   *   - viewport: { x, y, zoom }
   *   - nodeIndex: [{ id, type, x, y, w, h, groupId, zIndex, version }]
   *   - edgeIndex: [{ id, source, target, sourceHandle?, targetHandle?, type?, version }]
   */
  function loadWorkflowManifest(manifest) {
    if (!manifest || !Array.isArray(manifest.nodeIndex)) {
      console.warn('[Canvas Store] loadWorkflowManifest: 无效 manifest')
      return
    }
    const shells = manifest.nodeIndex.map(item => {
      const node = {
        id: item.id,
        type: item.type || 'image',
        position: { x: Number(item.x) || 0, y: Number(item.y) || 0 },
        data: {
          _shellLoading: true,
          _baseVersion: item.version || 1
        }
      }
      if (item.w != null) node.width = Number(item.w)
      if (item.h != null) node.height = Number(item.h)
      if (item.groupId) node.parentNode = item.groupId
      if (item.zIndex != null) node.zIndex = Number(item.zIndex)
      return node
    })
    const shellIds = new Set(shells.map(n => n.id))
    nodes.value = shells
    edges.value = (manifest.edgeIndex || [])
      .filter(e => shellIds.has(e.source) && shellIds.has(e.target))
      .map(e => {
        const edge = { id: e.id, source: e.source, target: e.target }
        if (e.sourceHandle) edge.sourceHandle = e.sourceHandle
        if (e.targetHandle) edge.targetHandle = e.targetHandle
        if (e.type) edge.type = e.type
        return edge
      })
    if (manifest.viewport) viewport.value = manifest.viewport
    console.log(`[Canvas Store] manifest 已载入：${shells.length} 节点 / ${edges.value.length} 边`)
  }

  /**
   * Phase 2.4 — 用 LRU 缓存里的完整 node data 合并进 Shell 节点
   *
   * 由外部 incrementalLoader 在拉到节点 data 时回调；也支持手动从缓存补齐。
   * 不会覆盖已经被用户编辑过（_dirty）的字段。
   */
  function applyIncrementalNode(node, options = {}) {
    if (!node || !node.id) return
    const target = nodes.value.find(n => n.id === node.id)
    if (!target) {
      nodes.value.push({ ...node, data: { ...(node.data || {}) } })
      return
    }
    if (options.remote && target.data?.__collabDirty) {
      const currentTab = getCurrentTab()
      if (currentTab) currentTab.collabStale = true
      return
    }
    if (Number.isSafeInteger(node.version) && Number.isSafeInteger(target.version) && node.version < target.version) return
    let incomingData = node.data || {}
    // 节点已重新提交生成，远端带回的仍是上一次任务的结果：丢弃结果字段，避免"生成中"跳回旧视频。
    // 只判断带任务标识的完整节点；不带这些字段的局部补丁保持原合并行为。
    const carriesTaskIdentity = ['processingStartedAt', 'taskId', 'soraTaskId']
      .some(field => Object.prototype.hasOwnProperty.call(incomingData, field))
    if (carriesTaskIdentity && isStaleTaskResultForInFlightNode(target.data, incomingData)) {
      incomingData = { ...incomingData }
      for (const field of TASK_RESULT_FIELDS) delete incomingData[field]
      console.warn(`[Canvas Store] applyIncrementalNode: 忽略上一次任务的结果，保留本次生成状态 (nodeId=${node.id})`)
    }
    const wasShell = target.data?._shellLoading
    const localData = { ...(target.data || {}) }
    if (localData._mediaLoading && localData._originalMedia) {
      localData.sourceImages = localData._originalMedia.sourceImages || localData.sourceImages || []
      const isRegenerating = ['processing', 'pending'].includes(String(localData.status || '').toLowerCase())
      if (!isRegenerating) localData.output = localData._originalMedia.output || localData.output
    }

    // 关键保护：远端 stale 数据不应覆盖本地刚完成的生成结果。
    // 场景：
    //   1) 用户在 A 标签触发生成 → 任务回调把 output.urls 写到本地节点；
    //   2) 此时 WS resync / 远端 patch 因服务端写库延迟仍是旧版本（无 output 或空 output）；
    //   3) 默认 spread 合并会用空 output 覆盖刚完成的 output，节点变空白。
    // 处理：本地已有非空 output（图片/视频/音频 URL）且远端 incomingData
    //   没有更"丰富"的 output 时，保留本地 output。
    function hasNonEmptyOutput(out) {
      if (!out || typeof out !== 'object') return false
      if (typeof out.url === 'string' && out.url) return true
      if (Array.isArray(out.urls) && out.urls.some(u => typeof u === 'string' && u)) return true
      return false
    }

    const localHasOutput = hasNonEmptyOutput(localData.output)
    const incomingHasOutput = Object.prototype.hasOwnProperty.call(incomingData, 'output')
      ? hasNonEmptyOutput(incomingData.output)
      : false
    const incomingExplicitlyClearsOutput = Object.prototype.hasOwnProperty.call(incomingData, 'output')
      && !hasNonEmptyOutput(incomingData.output)

    // 同样保护 status: 远端旧版本仍为 processing 而本地已经 success / error，不应回退。
    const TERMINAL_STATUSES = new Set(['success', 'error'])
    const localTerminal = TERMINAL_STATUSES.has(localData.status)
    const incomingHasStatus = Object.prototype.hasOwnProperty.call(incomingData, 'status')
    const incomingNonTerminal = incomingHasStatus && !TERMINAL_STATUSES.has(incomingData.status)

    const mergedData = {
      ...localData,
      ...incomingData,
      _shellLoading: false,
      _baseVersion: node.version || localData._baseVersion || 1
    }

    // 当远端要把 output 抹掉但本地已有完成结果时，恢复本地 output（含 progress/error 重置避免视觉抖动）
    if (localHasOutput && incomingExplicitlyClearsOutput && !incomingHasOutput) {
      mergedData.output = localData.output
      console.warn(`[Canvas Store] applyIncrementalNode: 拒绝用空 output 覆盖本地已完成结果 (nodeId=${node.id})`)
    }

    // 当本地已是终态而远端把 status 拉回 processing/pending 时，保留本地终态
    if (localTerminal && incomingNonTerminal) {
      mergedData.status = localData.status
      mergedData.progress = localData.progress
      if (typeof localData.error !== 'undefined') mergedData.error = localData.error
      console.warn(`[Canvas Store] applyIncrementalNode: 拒绝用 ${incomingData.status} 覆盖本地终态 ${localData.status} (nodeId=${node.id})`)
    }

    delete mergedData._shellLoading
    delete mergedData._mediaLoading
    delete mergedData._originalMedia
    delete mergedData.__collabDirty
    if (node.position && typeof node.position === 'object') {
      target.position = { ...(target.position || {}), ...node.position }
    }
    if (node.type) target.type = node.type
    if (typeof Object.assign === 'function') {
      target.data = mergedData
    }
    if (Number.isSafeInteger(node.version) && node.version > 0) {
      target.version = Math.max(node.version, target.version || 0)
      const currentTab = getCurrentTab()
      if (currentTab?.savedNodeVersions) currentTab.savedNodeVersions[node.id] = target.version
    }
    if (wasShell) {
      // Shell -> Full 切换时把节点缓存到 LRU
      try { getGlobalNodeDataCache().set(node.id, { ...node, data: mergedData }) } catch {}
    }
  }

  /**
   * Phase 2.4 — 标记某个节点为视口可见（外部 incrementalLoader 用）
   * 这里只是做一个 LRU touch，真正的批量请求由 loader 控制。
   */
  function touchNodeCache(id) {
    try { getGlobalNodeDataCache().get(id) } catch {}
  }

  /**
   * 导出工作流数据
   * 普通导出，不做清理（用于自动保存等场景）
   */
  function exportWorkflow() {
    return {
      nodes: nodes.value,
      edges: edges.value,
      viewport: viewport.value
    }
  }
  
  /**
   * 🔧 导出工作流数据（保存前清理版）
   * 清理所有 base64/blob 内联数据，只保留云端 URL
   * 用于手动保存/自动保存到服务器前的数据清理
   */
  function exportWorkflowForSave() {
    const currentTab = getCurrentTab()
    const collaborationWorkflow = currentTab?.workflowSpaceType === 'team'
    return { ...sanitizeWorkflowForSave({
      nodes: nodes.value,
      edges: edges.value,
      viewport: viewport.value
    }),
    clientTabId: currentTab?.id,
    clientId: currentTab?.id,
    protocolVersion: collaborationWorkflow ? 2 : undefined,
    baseRevision: collaborationWorkflow ? (Number(currentTab?.collabRevision) || 0) : undefined,
    collabEpoch: collaborationWorkflow ? (currentTab?.collabEpoch || undefined) : undefined,
    baseNodeVersions: currentTab?.savedNodeVersions ?? undefined }
  }

  function captureNodeVersions(nodeList) {
    return Object.fromEntries((nodeList || []).map(node => [node.id, Number(node.version) || 1]))
  }

  function applyWorkflowSaveVersions(workflow) {
    if (!workflow?.node_versions) return
    const tab = workflowTabs.value.find(item => item.workflowId === workflow.id ||
      (item.id === workflow.client_tab_id && (!item.workflowId || item.workflowId === workflow.id)))
    if (!tab) return
    const previous = tab.savedNodeVersions || {}
    tab.savedNodeVersions = Object.fromEntries(Object.entries(workflow.node_versions)
      .map(([id, version]) => [id, Math.max(version, previous[id] || 0)]))
    for (const node of [...(tab.nodes || []), ...(tab.id === activeTabId.value ? nodes.value : [])]) {
      if (tab.savedNodeVersions[node.id]) node.version = tab.savedNodeVersions[node.id]
    }
  }
  
  // ========== 多标签操作 ==========
  
  /**
   * 生成标签ID
   */
  function generateTabId() {
    return `tab-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`
  }

  /**
   * 将全局个人/团队空间切换到当前已保存工作流所属空间，避免生成记录写入错误 space_type
   * （例如：复刻到团队空间的工作流在全局仍为个人空间时，历史面板按团队筛选会看不到新图）
   */
  async function syncTeamSpaceFromWorkflowTab(tab) {
    if (!tab) return
    const st = tab.workflowSpaceType
    if (st !== 'personal' && st !== 'team') return
    const teamStore = useTeamStore()
    try {
      if (st === 'team' && tab.workflowTeamId) {
        if (!teamStore.myTeams.length) await teamStore.loadMyTeams()
        await teamStore.switchToTeam(tab.workflowTeamId)
      } else {
        teamStore.switchToPersonalSpace()
      }
    } catch (e) {
      console.warn('[CanvasStore] 同步工作流所属空间失败:', e?.message)
    }
  }
  
  /**
   * 创建新标签
   */
  function createTab(workflow = null) {
    if (workflowTabs.value.length >= maxTabs) {
      console.warn(`[Canvas] 已达到最大标签数量 ${maxTabs}`)
      return null
    }
    
    const tabId = generateTabId()
    
    // 有工作流数据时使用骨架加载策略，剥离媒体数据加快首次渲染
    const rawNodes = workflow?.nodes || []
    let tabNodes = rawNodes
    let needsMediaRestore = false
    if (rawNodes.length > 0) {
      tabNodes = createSkeletonNodes(rawNodes)
      needsMediaRestore = tabNodes.some(n => n.data?._mediaLoading)
    }
    
    // 清理指向被移除节点的边
    const tabNodeIds = new Set(tabNodes.map(n => n.id))
    const tabEdges = workflow?.edges
      ? cleanEdges(workflow.edges).filter(e => tabNodeIds.has(e.source) && tabNodeIds.has(e.target))
      : []
    
    const tab = {
      id: tabId,
      name: workflow?.name || t('canvas.newWorkflow'),
      description: workflow?.description || '',
      workflowId: workflow?.id || null,
      workflowUid: workflow?.workflow_uid || null,
      savedNodeVersions: workflow?.id ? captureNodeVersions(rawNodes) : null,
      collabRevision: workflow?.id ? (Number(workflow.collabRevision) || 0) : 0,
      collabEpoch: workflow?.id ? (workflow.collabEpoch || null) : null,
      // 已保存工作流：记录其所属空间，切换标签时同步全局空间，保证生成任务写入对应 image/video 历史
      workflowSpaceType: workflow?.id ? (workflow.space_type === 'team' ? 'team' : 'personal') : null,
      workflowTeamId: workflow?.id && workflow.space_type === 'team' ? workflow.team_id : null,
      nodes: tabNodes,
      edges: tabEdges,
      viewport: workflow?.viewport || { x: 0, y: 0, zoom: 1 },
      hasChanges: false
    }
    
    workflowTabs.value.push(tab)
    switchToTab(tabId)
    
    // 骨架渲染后异步恢复媒体数据
    if (needsMediaRestore) {
      nextTick(() => asyncRestoreMedia())
    }
    
    return tab
  }
  
  /**
   * 切换标签
   */
  function switchToTab(tabId) {
    const targetTab = workflowTabs.value.find(t => t.id === tabId)

    if (!targetTab) return

    // 仅在切换到不同 tab 时，才把当前画布数据回写到原 tab。
    // 如果调用方先更新了 targetTab.nodes/edges 再 switchToTab(同一个 tab)（例如重新加载已绑定的工作流），
    // 跳过此步可避免画布旧数据覆盖刚写入 targetTab 的最新数据。
    if (activeTabId.value !== tabId) {
      const currentTab = workflowTabs.value.find(t => t.id === activeTabId.value)
      if (currentTab) {
        historyByTab.set(currentTab, { opHistory, lastHistorySaveTime })
        try {
          currentTab.nodes = cloneNodeDataValue(nodes.value) || []
          currentTab.edges = cloneNodeDataValue(edges.value) || []
          currentTab.viewport = { ...viewport.value }
        } catch (e) {
          console.error('[Canvas] 保存标签状态失败:', e)
        }
      }
      const targetHistory = historyByTab.get(targetTab)
      opHistory = targetHistory?.opHistory || createOpHistory({ maxSize: 50 })
      lastHistorySaveTime = targetHistory?.lastHistorySaveTime || 0
      syncHistoryRefs()
      activeTabId.value = tabId
    }

    // 更新工作流元信息
    workflowMeta.value = targetTab.workflowId ? {
      id: targetTab.workflowId,
      workflow_uid: targetTab.workflowUid,
      name: targetTab.name,
      description: targetTab.description || ''
    } : null

    selectedNodeId.value = null
    selectedEdgeId.value = null
    selectedNodeIds.value = []

    // 同步设置新数据 - 深拷贝避免共享引用
    try {
      nodes.value = cloneNodeDataValue(targetTab.nodes) || []
      edges.value = cloneNodeDataValue(targetTab.edges) || []
    } catch (e) {
      console.error('[Canvas] 恢复标签数据失败:', e)
      nodes.value = []
      edges.value = []
    }
    viewport.value = { ...targetTab.viewport }

    void syncTeamSpaceFromWorkflowTab(targetTab)
  }
  
  /**
   * 关闭标签
   */
  function closeTab(tabId) {
    const index = workflowTabs.value.findIndex(t => t.id === tabId)
    if (index === -1) return
    
    // 如果是最后一个标签，清空画布并关闭所有标签（显示首页）
    if (workflowTabs.value.length === 1) {
      // 清空画布
      nodes.value = []
      edges.value = []
      viewport.value = { x: 0, y: 0, zoom: 1 }
      selectedNodeId.value = null
      selectedEdgeId.value = null
      selectedNodeIds.value = []
      workflowMeta.value = null
      
      // 清空标签列表
      workflowTabs.value = []
      activeTabId.value = null
      clearHistory()
      
      console.log('[Canvas] 已关闭最后一个标签，返回首页')
      return
    }
    
    // 如果关闭的是当前标签，切换到相邻标签
    if (tabId === activeTabId.value) {
      const nextIndex = index === workflowTabs.value.length - 1 ? index - 1 : index + 1
      switchToTab(workflowTabs.value[nextIndex].id)
    }
    
    // 移除标签
    workflowTabs.value.splice(index, 1)
  }
  
  /**
   * 更新当前标签名称
   */
  function updateCurrentTabName(name) {
    const currentTab = workflowTabs.value.find(t => t.id === activeTabId.value)
    if (currentTab) {
      currentTab.name = name
    }
  }

  /**
   * 更新当前标签描述
   */
  function updateCurrentTabDescription(description) {
    const nextDescription = description || ''
    const currentTab = workflowTabs.value.find(t => t.id === activeTabId.value)
    if (currentTab) {
      currentTab.description = nextDescription
    }
    if (workflowMeta.value) {
      workflowMeta.value.description = nextDescription
    }
  }
  
  /**
   * 更新指定标签名称
   */
  function updateTabName(tabId, name) {
    const tab = workflowTabs.value.find(t => t.id === tabId)
    if (tab) {
      tab.name = name
      // 如果是当前标签，也更新 workflowMeta
      if (tabId === activeTabId.value && workflowMeta.value) {
        workflowMeta.value.name = name
      }
    }
  }
  
  /**
   * 重排序标签
   */
  function reorderTabs(fromIndex, toIndex) {
    if (fromIndex === toIndex) return
    if (fromIndex < 0 || fromIndex >= workflowTabs.value.length) return
    if (toIndex < 0 || toIndex >= workflowTabs.value.length) return
    
    const tabs = [...workflowTabs.value]
    const [removed] = tabs.splice(fromIndex, 1)
    tabs.splice(toIndex, 0, removed)
    workflowTabs.value = tabs
  }
  
  /**
   * 标记当前标签有变更
   */
  function markCurrentTabChanged() {
    const currentTab = workflowTabs.value.find(t => t.id === activeTabId.value)
    if (currentTab) {
      currentTab.hasChanges = true
    }
  }
  
  /** 保存请求完成后，按发起请求时的标签更新状态。 */
  function markCurrentTabSaved(workflowId = null, workflowUid = null, metadata = null, tabId = activeTabId.value) {
    const tab = workflowTabs.value.find(t => t.id === tabId)
    if (!tab || (workflowId && tab.workflowId && tab.workflowId !== workflowId)) return

    const isActive = tabId === activeTabId.value
    tab.hasChanges = false
    if (workflowId) {
      tab.workflowId = workflowId
      tab.savedNodeVersions ??= captureNodeVersions(isActive ? nodes.value : tab.nodes)
    }
    if (workflowUid) tab.workflowUid = workflowUid
    if (typeof metadata?.name === 'string') tab.name = metadata.name
    if (typeof metadata?.description === 'string') tab.description = metadata.description
    if (typeof metadata?.space_type === 'string') {
      tab.workflowSpaceType = metadata.space_type === 'team' ? 'team' : 'personal'
      tab.workflowTeamId = metadata.space_type === 'team' ? metadata.team_id : null
    }
    if (isActive && workflowId) {
      workflowMeta.value = {
        ...(workflowMeta.value?.id === workflowId ? workflowMeta.value : {}),
        id: workflowId,
        workflow_uid: tab.workflowUid,
        name: tab.name,
        description: tab.description || '',
        ...(metadata?.project_id ? { project_id: metadata.project_id } : {})
      }
    }
  }

  // workflowId：响应所属工作流。异步响应可能在切换标签后才返回，必须写回对应标签，不能写入当前激活的其他标签
  // clientTabId：新建工作流首次保存时响应先于 markCurrentTabSaved 返回，标签尚无 workflowId，按发起保存的标签匹配
  function setCollaborationState({ workflowId, clientTabId, collabRevision, collabEpoch } = {}) {
    const currentTab = workflowId
      ? workflowTabs.value.find(item => item.workflowId === workflowId ||
        (clientTabId && item.id === clientTabId && !item.workflowId))
      : workflowTabs.value.find(item => item.id === activeTabId.value)
    if (!currentTab) return
    if (Number.isFinite(Number(collabRevision))) {
      currentTab.collabRevision = Math.max(Number(currentTab.collabRevision) || 0, Number(collabRevision))
    }
    if (collabEpoch) currentTab.collabEpoch = String(collabEpoch)
  }

  function markCollaborationStale(reason = 'conflict') {
    const currentTab = getCurrentTab()
    if (currentTab) {
      currentTab.collabStale = true
      currentTab.collabStaleReason = reason
    }
  }
  
  /**
   * 在新标签中打开工作流
   */
  function openWorkflowInNewTab(workflow) {
    if (workflow.id) {
      const existingTab = workflowTabs.value.find(t => t.workflowId === workflow.id)
      if (existingTab) {
        // 用服务器最新数据更新已有标签，避免加载旧/损坏的缓存数据
        if (Array.isArray(workflow.nodes)) {
          const freshNodes = createSkeletonNodes(workflow.nodes)
          const freshNodeIds = new Set(freshNodes.map(n => n.id))
          const freshEdges = workflow.edges
            ? cleanEdges(workflow.edges).filter(e => freshNodeIds.has(e.source) && freshNodeIds.has(e.target))
            : []
          existingTab.nodes = freshNodes
          existingTab.edges = freshEdges
          existingTab.savedNodeVersions = captureNodeVersions(workflow.nodes)
          existingTab.collabRevision = Number(workflow.collabRevision) || existingTab.collabRevision || 0
          existingTab.collabEpoch = workflow.collabEpoch || existingTab.collabEpoch || null
          if (workflow.viewport) {
            existingTab.viewport = workflow.viewport
          }
          existingTab.name = workflow.name || existingTab.name
          existingTab.description = workflow.description || existingTab.description || ''
        }
        if (workflow.id) {
          existingTab.workflowSpaceType = workflow.space_type === 'team' ? 'team' : 'personal'
          existingTab.workflowTeamId = workflow.space_type === 'team' ? workflow.team_id : null
        }
        switchToTab(existingTab.id)
        // 恢复媒体
        const needsMedia = existingTab.nodes.some(n => n.data?._mediaLoading)
        if (needsMedia) {
          nextTick(() => asyncRestoreMedia())
        }
        return existingTab
      }
    }
    
    return createTab(workflow)
  }
  
  /**
   * 关闭所有标签并重置画布到初始状态
   */
  function closeAllTabs() {
    nodes.value = []
    edges.value = []
    viewport.value = { x: 0, y: 0, zoom: 1 }
    selectedNodeId.value = null
    selectedEdgeId.value = null
    selectedNodeIds.value = []
    workflowMeta.value = null
    workflowTabs.value = []
    activeTabId.value = null
    clearHistory()
  }

  /**
   * 初始化默认标签（如果没有标签时调用）
   */
  function initDefaultTab() {
    if (workflowTabs.value.length === 0) {
      createTab()
    }
  }
  
  /**
   * 获取当前标签
   */
  function getCurrentTab() {
    return workflowTabs.value.find(t => t.id === activeTabId.value)
  }

  /**
   * 导出完整多标签会话，包含当前活动标签的最新画布状态。
   */
  function exportWorkflowSession() {
    const currentTabId = activeTabId.value
    const tabs = workflowTabs.value.map(tab => {
      const isActive = tab.id === currentTabId
      const tabNodes = isActive ? nodes.value : tab.nodes
      const tabEdges = isActive ? edges.value : tab.edges
      const tabViewport = isActive ? viewport.value : tab.viewport

      return {
        id: tab.id,
        name: tab.name,
        workflowId: tab.workflowId,
        workflowUid: tab.workflowUid,
        savedNodeVersions: tab.savedNodeVersions ? { ...tab.savedNodeVersions } : null,
        collabRevision: Number(tab.collabRevision) || 0,
        collabEpoch: tab.collabEpoch || null,
        description: tab.description || '',
        workflowSpaceType: tab.workflowSpaceType,
        workflowTeamId: tab.workflowTeamId,
        nodes: JSON.parse(JSON.stringify(toRaw(tabNodes || []))),
        edges: JSON.parse(JSON.stringify(toRaw(tabEdges || []))),
        viewport: { ...(tabViewport || { x: 0, y: 0, zoom: 1 }) },
        hasChanges: !!tab.hasChanges
      }
    })

    return {
      tabs,
      activeTabId: currentTabId
    }
  }

  /**
   * 从刷新前保存的会话恢复所有打开的工作流标签。
   */
  function restoreWorkflowSession(session) {
    if (!session || !Array.isArray(session.tabs) || session.tabs.length === 0) {
      return false
    }

    const restoredTabs = session.tabs.slice(0, maxTabs).map(tab => {
      const tabNodes = Array.isArray(tab.nodes) ? JSON.parse(JSON.stringify(tab.nodes)) : []
      const tabNodeIds = new Set(tabNodes.map(n => n.id))
      const tabEdges = Array.isArray(tab.edges)
        ? cleanEdges(tab.edges).filter(e => tabNodeIds.has(e.source) && tabNodeIds.has(e.target))
        : []

      return {
        id: tab.id || generateTabId(),
        name: tab.name || t('canvas.newWorkflow'),
        description: tab.description || '',
        workflowId: tab.workflowId || null,
        workflowUid: tab.workflowUid || null,
        savedNodeVersions: tab.savedNodeVersions ? { ...tab.savedNodeVersions } : null,
        collabRevision: Number(tab.collabRevision) || 0,
        collabEpoch: tab.collabEpoch || null,
        workflowSpaceType: tab.workflowSpaceType || null,
        workflowTeamId: tab.workflowTeamId || null,
        nodes: tabNodes,
        edges: tabEdges,
        viewport: tab.viewport || { x: 0, y: 0, zoom: 1 },
        hasChanges: !!tab.hasChanges
      }
    })

    workflowTabs.value = restoredTabs
    activeTabId.value = null

    const activeId = restoredTabs.some(tab => tab.id === session.activeTabId)
      ? session.activeTabId
      : restoredTabs[0].id
    switchToTab(activeId)

    // 会话恢复后，如有节点处于骨架(_mediaLoading)态，异步把原始媒体补回，
    // 避免恢复后图片/视频 url 仍是空导致用户感知为"内容丢失"。
    if (nodes.value.some(n => n.data?._mediaLoading)) {
      nextTick(() => asyncRestoreMedia())
    }

    return true
  }
  
  /**
   * 合并工作流到当前画布（拖拽合并）
   * @param {Object} workflow - 要合并的工作流数据
   * @param {Object} dropPosition - 放置位置（画布坐标）
   */
  function mergeWorkflowToCanvas(workflow, dropPosition = { x: 100, y: 100 }) {
    if (!workflow) return
    
    console.log('[Canvas] 合并工作流到画布:', workflow.name, '位置:', dropPosition)
    
    // 如果没有标签，先创建一个
    if (workflowTabs.value.length === 0) {
      createTab()
    }
    
    saveHistory({ force: true }) // 保存历史用于撤销
    
    const workflowNodes = workflow.nodes || []
    const workflowEdges = workflow.edges || []
    
    if (workflowNodes.length === 0) {
      console.log('[Canvas] 工作流没有节点，跳过合并')
      return
    }
    
    // 计算工作流节点的边界框
    let minX = Infinity, minY = Infinity
    workflowNodes.forEach(node => {
      if (node.position) {
        minX = Math.min(minX, node.position.x)
        minY = Math.min(minY, node.position.y)
      }
    })
    
    // 计算偏移量，使工作流放置到 dropPosition
    const offsetX = dropPosition.x - minX
    const offsetY = dropPosition.y - minY
    
    // ID 映射表（旧ID -> 新ID）
    const idMap = {}
    
    // 添加节点（使用新的ID并应用偏移）
    workflowNodes.forEach(node => {
      const oldId = node.id
      const newId = generateId()
      idMap[oldId] = newId
      
      const newNode = {
        ...node,
        id: newId,
        position: {
          x: (node.position?.x || 0) + offsetX,
          y: (node.position?.y || 0) + offsetY
        }
      }
      
      // 深拷贝 data
      if (node.data) {
        newNode.data = JSON.parse(JSON.stringify(node.data))
      }
      
      nodes.value.push(newNode)
    })
    
    // 添加连线（更新 source 和 target 为新ID）
    workflowEdges.forEach(edge => {
      const newSourceId = idMap[edge.source]
      const newTargetId = idMap[edge.target]
      
      if (newSourceId && newTargetId) {
        const newEdge = {
          ...edge,
          id: `edge-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          source: newSourceId,
          target: newTargetId
        }
        edges.value.push(newEdge)
      }
    })
    
    // 标记当前标签有变更
    markCurrentTabChanged()
    
    console.log('[Canvas] 合并完成，新增节点:', workflowNodes.length, '新增连线:', workflowEdges.length)
  }
  
  // ========== 工具函数 ==========
  
  function generateId() {
    return `node-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  }
  
  function getDefaultTitle(type) {
    const titles = {
      'text-input': '文本输入',
      'image-input': '图片上传',
      'video-input': '视频上传',
      'text-to-image': '图片生成',
      'image-to-image': '图片转换',
      'text-to-video': '视频生成',
      'image-to-video': '图生视频',
      'llm-prompt-enhance': '提示词优化',
      'llm-image-describe': '图片描述',
      'preview-output': '预览输出'
    }
    return titles[type] || '节点'
  }
  
  /**
   * 获取节点的上游节点
   */
  function getUpstreamNodes(nodeId) {
    const upstreamEdges = edges.value.filter(e => e.target === nodeId)
    return upstreamEdges.map(e => nodes.value.find(n => n.id === e.source)).filter(Boolean)
  }
  
  /**
   * 获取节点的下游节点
   */
  function getDownstreamNodes(nodeId) {
    const downstreamEdges = edges.value.filter(e => e.source === nodeId)
    return downstreamEdges.map(e => nodes.value.find(n => n.id === e.target)).filter(Boolean)
  }
  
  // ========== 编组操作 ==========
  
  /**
   * 创建节点编组
   */
  function createGroup(nodeIds, groupName = null, options = {}) {
    if (nodeIds.length < 2) {
      console.warn('[Canvas Store] 需要至少 2 个节点才能创建编组')
      return null
    }
    
    if (!options.skipHistory) {
      saveHistory({ force: true })
    }
    
    const groupId = `group-${Date.now()}`
    const name = groupName || `新建组`
    
    // 半透明无色配色方案（清爽风格）
    const lightColors = [
      { bg: 'rgba(100, 116, 139, 0.08)', border: 'rgba(100, 116, 139, 0.25)' },      // 灰蓝
      { bg: 'rgba(107, 114, 128, 0.08)', border: 'rgba(107, 114, 128, 0.25)' },      // 灰色
      { bg: 'rgba(99, 102, 241, 0.08)', border: 'rgba(99, 102, 241, 0.25)' },        // 靛蓝
      { bg: 'rgba(139, 92, 246, 0.08)', border: 'rgba(139, 92, 246, 0.25)' },        // 紫色
      { bg: 'rgba(59, 130, 246, 0.08)', border: 'rgba(59, 130, 246, 0.25)' },        // 蓝色
      { bg: 'rgba(16, 185, 129, 0.08)', border: 'rgba(16, 185, 129, 0.25)' },        // 青色
    ]
    
    const colorScheme = lightColors[nodeGroups.value.length % lightColors.length]
    
    const group = {
      id: groupId,
      name: name,
      nodeIds: [...nodeIds],
      color: colorScheme.bg,
      borderColor: colorScheme.border
    }
    
    nodeGroups.value.push(group)
    
    // 为节点添加编组标记
    nodeIds.forEach(nodeId => {
      updateNodeData(nodeId, {
        groupId: groupId,
        groupColor: colorScheme.bg
      })
    })
    
    console.log(`[Canvas Store] 已创建编组 "${name}"，包含 ${nodeIds.length} 个节点`)
    return group
  }

  function createVisibleGroup(nodeIds, groupName = null, options = {}) {
    const memberNodes = nodeIds
      .map(nodeId => nodes.value.find(node => node.id === nodeId))
      .filter(Boolean)
    if (memberNodes.length < 2) return null

    const geometryNodes = resolveVisibleGroupGeometryNodes(memberNodes, options.geometryNodes)
    const geometry = getVisibleGroupGeometry(geometryNodes, options)
    if (!geometry) return null

    if (!options.skipHistory) {
      saveHistory({ force: true })
    }
    const group = createGroup(nodeIds, groupName, { skipHistory: true })
    if (!group) return null

    memberNodes.forEach(node => {
      node.draggable = true
      node.selected = false
      node.zIndex = 1
      node.style = { ...node.style, zIndex: 1 }
    })

    addNode({
      id: group.id,
      type: 'group',
      position: geometry.position,
      zIndex: -1000,
      style: { zIndex: -1000 },
      draggable: true,
      selectable: true,
      selected: true,
      data: {
        groupName: group.name,
        groupColor: group.color,
        borderColor: group.borderColor,
        nodeIds: [...nodeIds],
        width: geometry.width,
        height: geometry.height,
        nodeOffsets: geometry.nodeOffsets
      }
    }, true)

    selectNode(group.id)
    selectedNodeId.value = group.id
    selectedNodeIds.value = [group.id]
    if (!options.skipHistory) {
      saveHistory({ force: true })
    }
    return group
  }
  
  /**
   * 解散编组
   */
  function disbandGroup(groupId) {
    const group = nodeGroups.value.find(g => g.id === groupId)
    if (!group) return
    
    saveHistory({ force: true })
    
    // 移除节点的编组标记，恢复可拖拽
    group.nodeIds.forEach(nodeId => {
      const node = nodes.value.find(n => n.id === nodeId)
      if (node) {
        // 恢复节点的可拖拽状态
        node.draggable = true
        // 移除编组标记
        updateNodeData(nodeId, {
          groupId: null,
          groupColor: null
        })
      }
    })
    
    // 移除编组
    nodeGroups.value = nodeGroups.value.filter(g => g.id !== groupId)
    
    console.log(`[Canvas Store] 已解散编组 "${group.name}"`)
  }

  // ========== 编组执行 ==========

  // 编组执行状态: { [groupId]: { status, progress, total, completed, failed, currentNodes } }
  const groupExecutionState = ref({})
  // 停止信号: { [groupId]: true } 用于中断执行
  const groupExecutionAbort = ref({})

  // 不可执行的节点类型（没有 executeTriggered watch，或纯输入节点无需执行）
  const NON_EXECUTABLE_TYPES = new Set([
    'text-input', 'text',
    'image-input',
    'video-input',
    'audio-input',
    'group',
    'storyboard',
    'character-card',
    'seedance-character',
    'bytefor-character',
    'preview-output'
  ])

  /**
   * 获取编组内部的边（source 和 target 都在编组内）
   */
  function getGroupInternalEdges(groupId) {
    // 优先从 nodeGroups 获取，fallback 到 group 节点的 data.nodeIds
    const group = nodeGroups.value.find(g => g.id === groupId)
    const groupNode = nodes.value.find(n => n.id === groupId && n.type === 'group')
    const nodeIdList = group?.nodeIds || groupNode?.data?.nodeIds || []
    if (!nodeIdList.length) return []
    const idSet = new Set(nodeIdList)
    return edges.value.filter(e => idSet.has(e.source) && idSet.has(e.target))
  }

  /**
   * 拓扑排序（Kahn 算法）
   * 返回分层结果，同层节点可并行执行
   * 例如: [[n1, n2], [n3], [n4]]
   */
  function topologicalSort(nodeIds, internalEdges) {
    const idSet = new Set(nodeIds)
    // 构建入度表和邻接表
    const inDegree = {}
    const adjacency = {}
    for (const id of nodeIds) {
      inDegree[id] = 0
      adjacency[id] = []
    }
    for (const edge of internalEdges) {
      if (idSet.has(edge.source) && idSet.has(edge.target)) {
        inDegree[edge.target]++
        adjacency[edge.source].push(edge.target)
      }
    }
    // Kahn 算法，按层收集
    const layers = []
    let queue = nodeIds.filter(id => inDegree[id] === 0)
    const visited = new Set()

    while (queue.length > 0) {
      layers.push([...queue])
      const nextQueue = []
      for (const id of queue) {
        visited.add(id)
        for (const neighbor of adjacency[id]) {
          inDegree[neighbor]--
          if (inDegree[neighbor] === 0 && !visited.has(neighbor)) {
            nextQueue.push(neighbor)
          }
        }
      }
      queue = nextQueue
    }

    // 检测环：如果有节点未被访问，说明存在环
    const unvisited = nodeIds.filter(id => !visited.has(id))
    if (unvisited.length > 0) {
      console.warn('[Canvas Store] 编组内存在循环依赖，以下节点无法排序:', unvisited)
      // 将环中的节点作为最后一层追加
      layers.push(unvisited)
    }

    return layers
  }

  /**
   * 触发单个节点执行
   * 通过更新节点 data 中的 executeTriggered 标记通知节点组件
   */
  function triggerNodeExecution(nodeId) {
    updateNodeData(nodeId, {
      executeTriggered: Date.now(),
      triggeredByGroup: true
    })
  }

  /**
   * 等待节点执行完成
   * 通过 watch 节点 data.status 变化来判断
   * 返回 Promise，resolve 时携带最终状态
   */
  function waitForNodeCompletion(nodeId, groupId, timeoutMs = 900000) {
    return new Promise((resolve) => {
      const node = nodes.value.find(n => n.id === nodeId)
      if (!node) {
        resolve('error')
        return
      }

      // 如果节点已经处于终态，直接返回
      const currentStatus = node.data?.status
      if (currentStatus === 'completed' || currentStatus === 'success') {
        resolve('completed')
        return
      }
      if (currentStatus === 'error' || currentStatus === 'failed' || currentStatus === 'skipped') {
        resolve('error')
        return
      }

      let timer = null
      let resolved = false
      let stopWatcher = null
      let stopAbortWatcher = null

      const finish = (status) => {
        if (resolved) return
        resolved = true
        if (timer) clearTimeout(timer)
        if (stopWatcher) stopWatcher()
        if (stopAbortWatcher) stopAbortWatcher()
        resolve(status)
      }

      // 超时处理
      timer = setTimeout(() => {
        console.warn(`[Canvas Store] 节点 ${nodeId} 执行超时`)
        finish('timeout')
      }, timeoutMs)

      // 监听停止信号
      stopAbortWatcher = watch(
        () => groupExecutionAbort.value[groupId],
        (aborted) => {
          if (aborted) {
            finish('aborted')
          }
        }
      )

      // 监听节点状态变化
      stopWatcher = watch(
        () => {
          const n = nodes.value.find(n => n.id === nodeId)
          return n?.data?.status
        },
        (newStatus) => {
          if (newStatus === 'completed' || newStatus === 'success') {
            finish('completed')
          } else if (newStatus === 'error' || newStatus === 'failed' || newStatus === 'skipped') {
            finish('error')
          }
        },
        { immediate: false }
      )
    })
  }

  /**
   * 执行编组内所有节点（按拓扑顺序）
   * 同层节点并行执行，层间串行等待
   */
  async function executeGroup(groupId) {
    // 优先从 nodeGroups 获取，fallback 到 group 节点的 data.nodeIds
    const group = nodeGroups.value.find(g => g.id === groupId)
    const groupNode = nodes.value.find(n => n.id === groupId && n.type === 'group')
    const nodeIdList = group?.nodeIds || groupNode?.data?.nodeIds || []
    const groupName = group?.name || groupNode?.data?.groupName || groupId

    if (!nodeIdList.length) {
      console.warn('[Canvas Store] 编组内无节点:', groupId)
      return
    }

    // 获取编组内部边并做拓扑排序
    const internalEdges = getGroupInternalEdges(groupId)
    const layers = topologicalSort([...nodeIdList], internalEdges)
    const totalNodes = nodeIdList.length

    // 初始化执行状态
    groupExecutionState.value[groupId] = {
      status: 'running',
      progress: 0,
      total: totalNodes,
      completed: 0,
      failed: 0,
      currentNodes: []
    }
    // 清除停止信号
    groupExecutionAbort.value[groupId] = false

    console.log(`[Canvas Store] 开始执行编组 "${groupName}"，共 ${totalNodes} 个节点，${layers.length} 层`)

    let completedCount = 0
    let failedCount = 0

    try {
      for (let layerIdx = 0; layerIdx < layers.length; layerIdx++) {
        // 检查是否已停止
        if (groupExecutionAbort.value[groupId]) {
          console.log(`[Canvas Store] 编组 "${groupName}" 执行已停止`)
          break
        }

        const layer = layers[layerIdx]
        // 检查本层节点是否有上游失败的，如果有则标记为 skipped
        const executableNodes = []
        for (const nodeId of layer) {
          const upstreamInGroup = internalEdges
            .filter(e => e.target === nodeId)
            .map(e => e.source)
          const node = nodes.value.find(n => n.id === nodeId)
          const hasFailedUpstream = upstreamInGroup.some(upId => {
            const upNode = nodes.value.find(n => n.id === upId)
            return upNode?.data?.status === 'error' ||
                   upNode?.data?.status === 'failed' ||
                   upNode?.data?.status === 'skipped'
          })

          if (hasFailedUpstream) {
            // 上游失败，跳过此节点
            updateNodeData(nodeId, { status: 'skipped', triggeredByGroup: true })
            failedCount++
            completedCount++
            console.log(`[Canvas Store] 节点 ${nodeId} 因上游失败被跳过`)
          } else {
            executableNodes.push(nodeId)
          }
        }

        if (executableNodes.length === 0) continue

        // 更新当前执行层
        const state = groupExecutionState.value[groupId]
        state.currentNodes = [...executableNodes]

        // 并行触发本层所有可执行节点
        const promises = executableNodes.map(nodeId => {
          const node = nodes.value.find(n => n.id === nodeId)
          const nodeType = node?.type

          // 跳过不可执行的节点类型（如 text-input、text 等输入节点）
          if (NON_EXECUTABLE_TYPES.has(nodeType)) {
            console.log(`[Canvas Store] 节点 ${nodeId} (${nodeType}) 为输入节点，跳过执行`)
            return Promise.resolve('completed')
          }

          triggerNodeExecution(nodeId)
          return waitForNodeCompletion(nodeId, groupId)
        })

        // 等待本层所有节点完成
        const results = await Promise.all(promises)

        // 统计本层结果
        for (let i = 0; i < results.length; i++) {
          completedCount++
          if (results[i] === 'error' || results[i] === 'timeout') {
            failedCount++
          } else if (results[i] === 'aborted') {
            // 被中断，不再继续
            break
          }
        }

        // 更新进度
        const stateAfter = groupExecutionState.value[groupId]
        if (stateAfter) {
          stateAfter.completed = completedCount
          stateAfter.failed = failedCount
          stateAfter.progress = Math.round((completedCount / totalNodes) * 100)
        }
      }
    } catch (err) {
      console.error('[Canvas Store] 编组执行异常:', err)
    }

    // 最终状态更新
    const finalState = groupExecutionState.value[groupId]
    if (finalState) {
      finalState.currentNodes = []
      if (groupExecutionAbort.value[groupId]) {
        finalState.status = 'stopped'
      } else if (failedCount > 0) {
        finalState.status = 'partial'
      } else {
        finalState.status = 'completed'
      }
      finalState.completed = completedCount
      finalState.failed = failedCount
      finalState.progress = 100
    }

    console.log(`[Canvas Store] 编组 "${groupName}" 执行完毕，成功: ${completedCount - failedCount}，失败: ${failedCount}`)
  }

  /**
   * 停止编组执行
   */
  function stopGroupExecution(groupId) {
    groupExecutionAbort.value[groupId] = true
    const state = groupExecutionState.value[groupId]
    if (state) {
      state.status = 'stopping'
    }
    console.log(`[Canvas Store] 正在停止编组 ${groupId} 的执行`)
  }

  /**
   * 获取编组执行状态
   */
  function getGroupExecutionState(groupId) {
    return groupExecutionState.value[groupId] || null
  }

  return {
    // 状态
    nodes,
    edges,
    viewport,
    selectedNodeId,
    selectedEdgeId,
    selectedNodeIds,
    selectedNode,
    isEmpty,
    nodeCount,
    
    // 🔧 大画布性能模式状态
    isLargeCanvas,
    isVeryLargeCanvas,
    performanceMode,
    baselinePerformanceMode,
    performanceModeOverride,
    setPerformanceMode,
    edgesByTarget,
    edgesBySource,
    nodesById,
    
    // 历史记录状态
    canUndo,
    canRedo,
    hasClipboard,
    
    // 编组状态
    nodeGroups,
    
    // UI 状态
    isNodeSelectorOpen,
    nodeSelectorPosition,
    nodeSelectorFlowPosition,
    nodeSelectorTrigger,
    triggerNodeId,
    isContextMenuOpen,
    contextMenuPosition,
    contextMenuTargetNode,
    isCanvasContextMenuOpen,
    canvasContextMenuPosition,
    isBottomPanelVisible,
    
    // 节点操作
    addNode,
    updateNodeData,
    updateNodeDataForTab,
    commitMediaUpload,
    markMediaUploadFailed,
    findInactiveWorkflowTabNode,
    updateInactiveWorkflowTabNodeData,
    updateNodePosition,
    updateNodePositionsBatch,
    addNodeToGroup,
    moveNodeToGroup,
    removeNode,
    removeNodesBatch,
    selectNode,
    clearSelection,
    
    // 连线操作
    updateEdge,
    addEdge,
    removeEdge,
    transferNodeConnections,
    disconnectNodeInputs,
    disconnectNodeHandle,
    swapCellEdges,
    propagateData,
    
    // 历史记录操作
    saveHistory,
    cancelLatestHistory,
    undo,
    redo,
    trimHistory,
    clearHistory,
    getMemoryStats,
    NODE_WARNING_THRESHOLD,
    NODE_CRITICAL_THRESHOLD,
    
    // 剪贴板操作
    clipboard,
    copySelectedNodes,
    pasteNodes,
    duplicateNodeWithIncomingEdges,
    selectAllNodes,
    setSelectedNodeIds,
    
    // 编组操作
    createGroup,
    createVisibleGroup,
    disbandGroup,

    // 编组执行
    groupExecutionState,
    executeGroup,
    stopGroupExecution,
    getGroupExecutionState,
    getGroupInternalEdges,
    topologicalSort,

    // UI 操作
    openNodeSelector,
    closeNodeSelector,
    openContextMenu,
    closeContextMenu,
    openCanvasContextMenu,
    closeCanvasContextMenu,
    closeAllContextMenus,
    updateViewport,
    
    // 待连接连线
    pendingConnection,
    setPendingConnection,
    clearPendingConnection,
    
    // 拖拽连线
    isDraggingConnection,
    dragConnectionSource,
    dragConnectionPosition,
    dragConnectionStartPosition,
    dragConnectionDirection,
    preventSelectorClose,
    startDragConnection,
    updateDragConnectionPosition,
    endDragConnection,
    cancelDragConnection,
    
    // 图片编辑模式
    editingNodeId,
    editTool,
    editModeViewport,
    isInEditMode,
    enterEditMode,
    exitEditMode,
    switchEditTool,
    
    // 工作流操作
    workflowMeta,
    clearCanvas,
    loadWorkflow,
    loadWorkflowManifest,
    applyIncrementalNode,
    touchNodeCache,
    exportWorkflow,
    exportWorkflowForSave,
    applyWorkflowSaveVersions,
    setCollaborationState,
    markCollaborationStale,
    acknowledgeIncrementalResults,
    setIncrementalWriter,
    flushIncrementalWriter,
    
    // 多标签操作
    workflowTabs,
    activeTabId,
    maxTabs,
    createTab,
    switchToTab,
    closeTab,
    updateCurrentTabName,
    updateCurrentTabDescription,
    updateTabName,
    reorderTabs,
    markCurrentTabChanged,
    markCurrentTabSaved,
    openWorkflowInNewTab,
    initDefaultTab,
    closeAllTabs,
    getCurrentTab,
    exportWorkflowSession,
    restoreWorkflowSession,
    mergeWorkflowToCanvas,
    
    // 工具函数
    getUpstreamNodes,
    getDownstreamNodes
  }
})
