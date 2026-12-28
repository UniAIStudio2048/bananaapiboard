<script setup>
import AddToAgentButton from '../AddToAgentButton.vue'
import { usePromptEditHistory } from '@/composables/usePromptEditHistory'
import { useGroupExecutor } from '@/stores/canvas/groupNodeExecution.js'
import { canShowMediaPrompt } from '@/utils/mediaPromptPanel.js'
import NodeLabelRow from '../NodeLabelRow.vue'
import NodeResultHistory from '../NodeResultHistory.vue'
import { t as translateUi, currentLanguage } from '@/i18n'
import { mentionLabel, mentionType } from '@/utils/promptMediaBindings'

import SpeechControls from '../SpeechControls.vue'
import { speechInput, speechIssue, cloneSample } from '@/utils/speechInput'
import { prepareMusicReference } from '@/utils/seedMusicReference'
import { requestSeedVoicePreview } from '@/utils/seedVoicePreview'
import BreakdownReferenceDetails from '../BreakdownReferenceDetails.vue'
import SeedMediaTool from '../SeedMediaTool.vue'
import { useSeedToolTask } from '../useSeedToolTask'
import { applySeedToolResult } from '@/utils/seedMediaTools'
import SeedanceReviewButton from '../SeedanceReviewButton.vue'
defineOptions({
  inheritAttrs: false
})
/**
 * AudioNode.vue - 音频节点（统一设计）
 * 
 * 设计规范（与 VideoNode 保持一致）：
 * - 顶部标签：显示 "Audio"
 * - 主体区域：空状态显示快捷操作，有输出显示音频播放器
 * - 左侧(+)：可选输入
 * - 右侧(+)：输出连接
 * - 快捷创建：通过右侧输出端口连接到目标节点
 */
import { ref, reactive, computed, watch, nextTick, inject, onMounted, onUnmounted } from 'vue'
import { Upload, ChevronDown, ChevronRight, Clock3, Music2, AudioLines, ShieldCheck, Scissors, Gauge, Download, Maximize } from '@lucide/vue'
import { Handle, Position, useVueFlow } from '@vue-flow/core'
import { useCanvasStore, useUploadManager } from '@/stores/canvas'
import { useModelStatsStore } from '@/stores/canvas/modelStatsStore'
import { config, getTenantHeaders, getAvailableMusicModels, getAvailableAudioModels, refreshBrandConfig } from '@/config/tenant'
import { buildAudioModelGroups } from '@/config/audioModels'
import { showAlert, showConfirm, showInsufficientPointsDialog } from '@/composables/useCanvasDialog'
import { formatPoints } from '@/utils/format'
import { getCanvasNodeDownloadName } from '@/utils/canvasDirectory'
import { getVideoQuickActionSourceUrl } from '@/utils/canvasVideoQuickActions'
import { stripHtmlToText } from '@/utils/textNodeLlmMessages'
import { formatVideoGenerationElapsed, getVideoGenerationElapsedSeconds } from '@/utils/videoGenerationProgress.js'
import { calculateAudioPointsCost } from '@/utils/audioPricing'
import { buildRunningHubMusicInput, RUNNINGHUB_SUNO6_OPERATIONS } from '@/utils/runningHubMusic'
import { getUserNodeRate } from '@/utils/userGroupRate'
import { getTotalUserPoints } from '@/utils/points'
import { isTextareaResizeHandlePointer } from '@/utils/promptTextareaResize'
import { createConfigPanelWheelZoom } from '@/utils/configPanelWheelZoom'
import { handlePromptWheel as handlePromptWheelEvent } from '@/utils/promptWheel'
import { buildCanvasSubmitFingerprint, createCanvasDuplicateSubmitGuard } from '@/utils/canvasDuplicateSubmitGuard'
import { buildPromptSafetyDialog, isPromptSafetyBlockedError } from '@/utils/promptSafetyError'
import { copyPromptEditorSelection, selectPromptMentionForDeletion, getActivePromptMentionRange, getMentionPopupPosition, replacePromptEditorMentionText, getPromptEditorSelectionRange, hasBrokenPromptSegments, hasPromptEditorOrphanTextNodes, removePromptEditorOrphanTextNodes, restorePromptEditorSelection, serializePromptEditorContent } from '@/utils/promptMention'
import { getElementCenterFlowPosition } from '@/utils/canvasConnectionPosition'
import { watchLeftAddButtonDrag } from '@/utils/canvasLeftAddDrag'
import MusicTagsSelector from '@/components/canvas/MusicTagsSelector.vue'
import AudioEditorModal from '@/components/canvas/AudioEditorModal.vue'
import apiClient from '@/api/client'
import { submitAudioEdit } from '@/api/canvas/nodes'
import { uploadCanvasMedia } from '@/api/canvas/workflow'
import { useTeamStore } from '@/stores/team'
import { registerTask, getTasksByNodeId, removeCompletedTask } from '@/stores/canvas/backgroundTaskManager'
import { formatVideoNodeErrorMessage } from './video-error-message.js'
import { useNodeVisibility } from '@/composables/useNodeVisibility'
import { useImageHoverPreview } from '@/composables/useImageHoverPreview'
import PromptMentionPopup from '../PromptMentionPopup.vue'
import PromptMediaTag from '../PromptMediaTag.vue'
import TextReferenceCards from '../TextReferenceCards.vue'
import { upstreamTextReferences } from '@/utils/upstreamTextReferences.js'
import PromptTranslateButton from '../PromptTranslateButton.vue'
import VoicePresetPicker from '../VoicePresetPicker.vue'

const { onHoverStart, onAudioHoverStart, onVideoHoverStart, onHoverEnd } = useImageHoverPreview()

const props = defineProps({
  id: String,
  data: Object,
  selected: Boolean
})

const emit = defineEmits(['updateNodeInternals'])

const canvasStore = useCanvasStore()
const textReferences = computed(() => upstreamTextReferences(canvasStore, props.id))
useSeedToolTask(props, canvasStore)
const teamStore = useTeamStore()
const duplicateSubmitGuard = createCanvasDuplicateSubmitGuard()
const uploadManager = useUploadManager()
const modelStatsStore = useModelStatsStore()
modelStatsStore.ensureStarted()
const elapsedTimeNow = ref(Date.now())
let elapsedTimeTimer = null
const userInfo = inject('userInfo')
const canvasPromptInputScale = inject('canvasPromptInputScale', computed(() => ({ enabled: false, style: {} })))
const isPromptInputFixedScale = computed(() => !!canvasPromptInputScale.value?.enabled)
const promptInputFixedScaleStyle = computed(() => canvasPromptInputScale.value?.style || {})

// Vue Flow 实例 - 用于在节点尺寸变化时更新连线
const { updateNodeInternals, setViewport, getViewport, getSelectedNodes } = useVueFlow()

// 节点根元素引用（用于配置面板放大居中）
const nodeRef = ref(null)

// 🚀 节点可见性追踪：让 useNodeVisibility 把 data-node-visible 属性写到
// 最近的 .vue-flow__node 祖先元素上，触发 canvas.css 的 content-visibility 虚拟化。
const { isVisible: isNodeVisible } = useNodeVisibility(nodeRef)

// 配置面板放大相关（与 VideoNode 保持一致的交互逻辑）
const configPanelRef = ref(null)
const isConfigPanelExpanded = ref(false)
const EXPANDED_CONFIG_PANEL_NODE_ZOOM = 1
const { configPanelScale, handleConfigPanelWheel, resetConfigPanelScale } = createConfigPanelWheelZoom()
const interactionMode = inject('interactionMode', ref('comfyui'))

// 可用音乐模型列表 - 从租户配置动态获取
const musicModels = computed(() => {
  return [
    ...getAvailableMusicModels().map(model => ({ ...model, kind: 'music' })),
    ...getAvailableAudioModels().map(model => ({ ...model, kind: 'audio-model', icon: model.icon || '◉' }))
  ]
})

const selectedAudioGroup = ref('')
const audioModelGroups = computed(() => buildAudioModelGroups(
  musicModels.value,
  config.audio_model_groups || [],
  {
    musicLabel: translateUi('uiMessages.mdb9514212493'),
    ungroupedLabel: translateUi('uiMessages.md2909f1647e7')
  }
))
const visibleMusicModels = computed(() => audioModelGroups.value.flatMap(group => group.models))
const currentAudioGroupModels = computed(() => {
  const selectedGroup = audioModelGroups.value.find(group => group.value === selectedAudioGroup.value)
  return selectedGroup?.models || audioModelGroups.value[0]?.models || []
})

// 音乐生成相关状态
const savedMusicModel = ref(props.data.musicModel || '')
const selectedMusicModel = computed({
  get: () => savedMusicModel.value || visibleMusicModels.value[0]?.value || '',
  set: value => { savedMusicModel.value = value }
})
const customMode = ref(props.data.customMode || false)
const musicPrompt = ref(props.data.musicPrompt || '')
const promptEditorRenderKey = ref(0)
const hasManualPromptTextareaSize = ref(false)
const isSpeechToneMenuOpen = ref(false)
const isSpeechPauseMenuOpen = ref(false)
const isParalinguisticMenuOpen = ref(false)
const customSpeechPauseSeconds = ref('')
const title = ref(props.data.title || '')
const tags = ref(props.data.tags || '')
const negativeTags = ref(props.data.negativeTags || '')
const makeInstrumental = ref(props.data.makeInstrumental || false)
const runninghubWebhookUrl = ref(props.data.runninghubWebhookUrl || '')
const sunoV6Params = reactive({
  operation: props.data.sunoV6Operation || 'single', sourceTaskId: props.data.sourceTaskId || '', sourceTaskIds: props.data.sourceTaskIds || '',
  audioUrl: props.data.audioUrlInput || '', audioUrls: props.data.audioUrls || '', audioIndex: props.data.audioIndex || '', audioIndexes: props.data.audioIndexes || '',
  startS: props.data.startS || '', endS: props.data.endS || '', continueAt: props.data.continueAt || '', infillLyrics: props.data.infillLyrics || '',
  soundType: props.data.soundType || '', bpm: props.data.bpm || '', musicalKey: props.data.musicalKey || '', version: props.data.version || '',
  customModelId: props.data.customModelId || '', custom: props.data.custom ?? '', instrumental: props.data.instrumental ?? '', gptDescription: props.data.gptDescription || '', audioFormat: props.data.audioFormat || '',
  styleWeight: props.data.styleWeight ?? '', weirdness: props.data.weirdness ?? '', audioWeight: props.data.audioWeight ?? '', vocalGender: props.data.vocalGender || '',
  variety: props.data.variety || '', maxMode: props.data.maxMode || false, autoLyrics: props.data.autoLyrics || false, personaId: props.data.personaId || '', duration: props.data.duration || ''
})
const isGeneratingMusic = ref(false)
const voiceDialect = ref(props.data.voiceDialect || '')
const voiceAgeGender = ref(props.data.voiceAgeGender || '')
const voiceTexture = ref(props.data.voiceTexture || '')
const voicePace = ref(props.data.voicePace || '')
const voiceMood = ref(props.data.voiceMood || '')
const voiceArticulation = ref(props.data.voiceArticulation || '')
const voiceDelivery = ref(props.data.voiceDelivery || '')
const voiceIntensity = ref(props.data.voiceIntensity || '')
const voiceCustomDescription = ref(props.data.voiceCustomDescription || '')
const savedVoiceStyles = ref(
  Array.isArray(props.data.savedVoiceStyles)
    ? props.data.savedVoiceStyles.slice(0, 10).map((style, index) => ({
      id: String(style?.id || `voice-style-${index}`),
      name: String(style?.name || translateUi('uiMessages.mc0fdb0b3bb58', { value1: (index + 1) })),
      dialect: String(style?.dialect || ''),
      ageGender: String(style?.ageGender || ''),
      texture: String(style?.texture || ''),
      pace: String(style?.pace || ''),
      mood: String(style?.mood || ''),
      articulation: String(style?.articulation || ''),
      delivery: String(style?.delivery || ''),
      intensity: String(style?.intensity || ''),
      customDescription: String(style?.customDescription || '')
    }))
    : []
)
const voiceStyleSaveName = ref('')
const selectedVoicePreset = ref(props.data.selectedVoicePreset || null)
const showVoicePresetPicker = ref(false)

const voiceDesignOptions = {
  dialect: ['普通话', '粤语', '四川话', '吴语', '东北话', '河南话', '陕西话', '山东话', '天津话', '闽南话', '英文', '日语', '韩语', '西班牙语', '法语', '德语', '俄语', '阿拉伯语', '泰语', '越南语', '印尼语', '意大利语', '葡萄牙语', '印地语'],
  ageGender: ['儿童', '少年', '少女', '青年男声', '青年女声', '成熟男声', '成熟女声', '中年男声', '中年女声', '老年男声', '老年女声'],
  texture: ['清亮通透', '温暖醇厚', '低沉磁性', '柔和甜美', '沙哑颗粒感', '明亮有活力', '圆润饱满', '冷冽通透', '略带鼻音', '干净贴耳', '播音腔', '气声感'],
  pace: ['语速缓慢', '语速适中', '语速偏快', '节奏明快', '节奏舒缓', '从容有层次', '紧凑利落', '急促紧张', '渐快', '渐慢'],
  mood: ['自然亲切', '沉稳专业', '轻松愉悦', '温柔治愈', '富有感染力', '略带微笑', '平静真诚', '克制失落', '忧郁伤感', '无奈叹息', '惊喜兴奋', '紧张忐忑', '半信半疑', '庄重威严', '愤怒不满', '俏皮调侃'],
  articulation: ['吐字清晰', '字正腔圆', '咬字轻柔', '自然连读', '口语化自然', '像聊天一样亲近', '像讲故事一样娓娓道来', '略带含混', '慢慢咬字', '接地气'],
  delivery: ['短暂停顿', '转折处停顿', '每个短句之间留白', '关键词轻微重读', '数字与结论重读', '句尾稍作停留', '句尾轻微上扬', '句尾收住', '先轻后重', '结尾坚定'],
  intensity: ['轻声耳语感', '压低声音', '轻柔克制', '温和有力', '饱满有力', '情绪逐步加强', '强忍情绪', '爆发式表达', '略带喘息感', '近距离贴耳感']
}
const voiceDesignFields = [
  { key: 'dialect', get label() { return translateUi('uiMessages.m1f4eac7871f5') }, options: voiceDesignOptions.dialect },
  { key: 'ageGender', get label() { return translateUi('uiMessages.m3a966013308e') }, options: voiceDesignOptions.ageGender },
  { key: 'texture', get label() { return translateUi('uiMessages.mae5b7c3a940e') }, options: voiceDesignOptions.texture },
  { key: 'pace', get label() { return translateUi('uiMessages.m7c064f7a412b') }, options: voiceDesignOptions.pace },
  { key: 'mood', get label() { return translateUi('uiMessages.mab93b6300584') }, options: voiceDesignOptions.mood },
  { key: 'articulation', get label() { return translateUi('uiMessages.m2c07025809bb') }, options: voiceDesignOptions.articulation },
  { key: 'delivery', get label() { return translateUi('uiMessages.mfa056b7e7daa') }, options: voiceDesignOptions.delivery },
  { key: 'intensity', get label() { return translateUi('uiMessages.md3ba1ddc84ab') }, options: voiceDesignOptions.intensity }
]
const speechToneGroups = [
  {
    get label() { return translateUi('uiMessages.m85c1d6b308a5') },
    tones: [
      { get label() { return translateUi('uiMessages.m17eea351c960') }, token: '[laughing]' },
      { get label() { return translateUi('uiMessages.m7675cc0d27a7') }, token: '[sigh]' }
    ]
  },
  {
    get label() { return translateUi('uiMessages.m0e208ad0633f') },
    tones: [
      { get label() { return translateUi('uiMessages.me10b7570d9e8') }, token: '[Uhm]' },
      { get label() { return translateUi('uiMessages.m54920524747c') }, token: '[Shh]' },
      { get label() { return translateUi('uiMessages.mdd05a455a629') }, token: '[cough]' }
    ]
  },
  {
    get label() { return translateUi('uiMessages.m2409cbf8c88e') },
    tones: [
      { get label() { return translateUi('uiMessages.m588c04517a63') }, token: '[Question-ah]' },
      { get label() { return translateUi('uiMessages.m075a34bb0487') }, token: '[Question-ei]' },
      { get label() { return translateUi('uiMessages.m8b95d65e437d') }, token: '[Question-en]' },
      { get label() { return translateUi('uiMessages.m4b8b2cb18acf') }, token: '[Question-oh]' },
      { get label() { return translateUi('uiMessages.mc9c374c5926b') }, token: '[Confirmation-en]' }
    ]
  },
  {
    get label() { return translateUi('uiMessages.m5365e0a0edfb') },
    tones: [
      { get label() { return translateUi('uiMessages.mbd417d12b4ae') }, token: '[Surprise-wa]' },
      { get label() { return translateUi('uiMessages.mcd5f201cc795') }, token: '[Surprise-yo]' },
      { get label() { return translateUi('uiMessages.m5041a02b9050') }, token: '[Surprise-ah]' },
      { get label() { return translateUi('uiMessages.mbff22daf78ff') }, token: '[Surprise-oh]' },
      { get label() { return translateUi('uiMessages.m13c88b2d39a9') }, token: '[Dissatisfaction-hnn]' }
    ]
  }
]
const speechPauseOptions = [0.25, 0.5, 1, 1.5]
const paralinguisticCues = [
  '笑声', '轻笑', '咳嗽', '清嗓子', '呻吟', '正常换气', '喘气', '吸气',
  '叹气', '哼', '打嗝', '咂嘴', '哼唱', '嘶嘶声', '呃', '喷嚏'
]
const voiceOptionKeys = {
  "普通话": "uiMessages.mf43591b09c1b",
  "粤语": "uiMessages.m3b0aa680e2b6",
  "四川话": "uiMessages.m15cfa1cb1cef",
  "吴语": "uiMessages.m3419d825b1d7",
  "东北话": "uiMessages.mf9bf8d2b7a1d",
  "河南话": "uiMessages.m681908ed772d",
  "陕西话": "uiMessages.m607f03f32c5b",
  "山东话": "uiMessages.m79a9a91f4dd3",
  "天津话": "uiMessages.m1fe03132f080",
  "闽南话": "uiMessages.m17e3233bcd0c",
  "英文": "uiMessages.m348ea84c6046",
  "日语": "uiMessages.m3a944ddb3868",
  "韩语": "uiMessages.m259cdcf75199",
  "西班牙语": "uiMessages.m6c872d27f835",
  "法语": "uiMessages.m99cdf164a814",
  "德语": "uiMessages.m7566092dce72",
  "俄语": "uiMessages.mbdb6608a4dc8",
  "阿拉伯语": "uiMessages.mfc9a0bdeb77f",
  "泰语": "uiMessages.ma15fb0d0595f",
  "越南语": "uiMessages.m8648ba069ee0",
  "印尼语": "uiMessages.m1f3ef878b068",
  "意大利语": "uiMessages.m5bdde8257c53",
  "葡萄牙语": "uiMessages.m6ce072a79389",
  "印地语": "uiMessages.m99012cae1587",
  "儿童": "uiMessages.m5246f67f9da5",
  "少年": "uiMessages.m749ca4675490",
  "少女": "uiMessages.mdef0173ec2e7",
  "青年男声": "uiMessages.m7170effbb43d",
  "青年女声": "uiMessages.m71cfecd3fe3b",
  "成熟男声": "uiMessages.mc60e14de5059",
  "成熟女声": "uiMessages.m0e0c5fcb6626",
  "中年男声": "uiMessages.mbc04ac482ae1",
  "中年女声": "uiMessages.m9d097c6df12f",
  "老年男声": "uiMessages.mb3af0adcfe65",
  "老年女声": "uiMessages.m578c31d951ae",
  "清亮通透": "uiMessages.mb5ccca333d5d",
  "温暖醇厚": "uiMessages.m4a65980e023d",
  "低沉磁性": "uiMessages.ma3a411d94748",
  "柔和甜美": "uiMessages.mf1ec00f85614",
  "沙哑颗粒感": "uiMessages.me9b2105c6757",
  "明亮有活力": "uiMessages.mfdf3df400c82",
  "圆润饱满": "uiMessages.m1ed59842e88f",
  "冷冽通透": "uiMessages.m8f72235cb6a1",
  "略带鼻音": "uiMessages.m0fe1fa5c766f",
  "干净贴耳": "uiMessages.m8de2c0545fdf",
  "播音腔": "uiMessages.m7e41612160d2",
  "气声感": "uiMessages.m45c3c79ff529",
  "语速缓慢": "uiMessages.m277fcfa92fab",
  "语速适中": "uiMessages.meaeca26c613a",
  "语速偏快": "uiMessages.m4177a31ad8ec",
  "节奏明快": "uiMessages.m0d98480c09c3",
  "节奏舒缓": "uiMessages.m28ec1f65d3ca",
  "从容有层次": "uiMessages.m2cd1f03d05a7",
  "紧凑利落": "uiMessages.ma986eb982c0c",
  "急促紧张": "uiMessages.m73dafa1f6ff6",
  "渐快": "uiMessages.m21e188b85d99",
  "渐慢": "uiMessages.mfe588b0b69da",
  "自然亲切": "uiMessages.m7999d7101f22",
  "沉稳专业": "uiMessages.m23ff879876af",
  "轻松愉悦": "uiMessages.m5e87a4cfd9b9",
  "温柔治愈": "uiMessages.mda513cf13045",
  "富有感染力": "uiMessages.m033e2127d1fb",
  "略带微笑": "uiMessages.mda0113ac5415",
  "平静真诚": "uiMessages.mc6d58940bb56",
  "克制失落": "uiMessages.m0c9f9584c52b",
  "忧郁伤感": "uiMessages.m101e1d21ac14",
  "无奈叹息": "uiMessages.meb9d8ced5833",
  "惊喜兴奋": "uiMessages.mf38b5a2742ef",
  "紧张忐忑": "uiMessages.maeaa49c01b5b",
  "半信半疑": "uiMessages.m82a45b82d1f1",
  "庄重威严": "uiMessages.mf8b750a22486",
  "愤怒不满": "uiMessages.m2819d61dc4dc",
  "俏皮调侃": "uiMessages.m1770c430e1e2",
  "吐字清晰": "uiMessages.m3b3be625bb28",
  "字正腔圆": "uiMessages.md66458c52e69",
  "咬字轻柔": "uiMessages.me3ae779a8cc9",
  "自然连读": "uiMessages.me7aa83862d7e",
  "口语化自然": "uiMessages.m200a14226b82",
  "像聊天一样亲近": "uiMessages.m148dee3e31d0",
  "像讲故事一样娓娓道来": "uiMessages.m1be344541f0c",
  "略带含混": "uiMessages.md1719c9cb46c",
  "慢慢咬字": "uiMessages.m21ee5b339060",
  "接地气": "uiMessages.m38904553331f",
  "短暂停顿": "uiMessages.m8dd27b95adad",
  "转折处停顿": "uiMessages.m808b2e5213ee",
  "每个短句之间留白": "uiMessages.me84570cde857",
  "关键词轻微重读": "uiMessages.m2b1b903c5c15",
  "数字与结论重读": "uiMessages.ma813969dfc9d",
  "句尾稍作停留": "uiMessages.m15b9774bf1c6",
  "句尾轻微上扬": "uiMessages.m987aab62526a",
  "句尾收住": "uiMessages.mf4114b46d126",
  "先轻后重": "uiMessages.m8bb0de6202cc",
  "结尾坚定": "uiMessages.m4ef128a0a48a",
  "轻声耳语感": "uiMessages.m7faca489a0fb",
  "压低声音": "uiMessages.mbafb76381d27",
  "轻柔克制": "uiMessages.m838ec9310006",
  "温和有力": "uiMessages.m72fdf8dd00d0",
  "饱满有力": "uiMessages.m2b1caacc8806",
  "情绪逐步加强": "uiMessages.mb0cae3c7a692",
  "强忍情绪": "uiMessages.m5973fab79530",
  "爆发式表达": "uiMessages.ma47f4d7e4e85",
  "略带喘息感": "uiMessages.m8e567ba4b44c",
  "近距离贴耳感": "uiMessages.m3faa8ce509fd",
  "笑声": "uiMessages.m17eea351c960",
  "轻笑": "uiMessages.m64f89dce140a",
  "咳嗽": "uiMessages.mdd05a455a629",
  "清嗓子": "uiMessages.m210089954742",
  "呻吟": "uiMessages.m67d163c409b7",
  "正常换气": "uiMessages.md8781893b970",
  "喘气": "uiMessages.m392a381b3797",
  "吸气": "uiMessages.m15b19641650f",
  "叹气": "uiMessages.m7675cc0d27a7",
  "哼": "uiMessages.m386ebbdaf94c",
  "打嗝": "uiMessages.m8f8333b1c7b1",
  "咂嘴": "uiMessages.mee31b0b1f75f",
  "哼唱": "uiMessages.m4cee31766cc9",
  "嘶嘶声": "uiMessages.maadb0eaf8d5a",
  "呃": "uiMessages.m6aa9c5da2dbf",
  "喷嚏": "uiMessages.m236e3ca7c526"
}
function getVoiceOptionLabel(value) {
  return voiceOptionKeys[value] ? translateUi(voiceOptionKeys[value]) : value
}

const voiceDesignStyle = computed(() => [
  voiceDialect.value,
  voiceAgeGender.value,
  voiceTexture.value,
  voicePace.value,
  voiceMood.value,
  voiceArticulation.value,
  voiceDelivery.value,
  voiceIntensity.value,
  voiceCustomDescription.value.trim()
].filter(Boolean).join('，'))
const voiceStyleTriggerLabel = computed(() => voiceAgeGender.value ? translateUi('uiMessages.ma5e06f590054', { value1: (getVoiceOptionLabel(voiceAgeGender.value)) }) : translateUi('uiMessages.m6ab9d2bde92c'))
const voiceStylePanelTitle = computed(() => audioCapability.value === 'voice_clone' ? translateUi('uiMessages.m5b3a0a448d87') : translateUi('uiMessages.mbc0a648fdf81'))
const voicePresetTriggerLabel = computed(() => selectedVoicePreset.value?.name || translateUi('uiMessages.m74c516c07587'))

// 模型下拉框状态
const isMusicModelDropdownOpen = ref(false)
const musicModelSelectorRef = ref(null)
const dropdownDirection = ref('down')
const isVoiceStyleDropdownOpen = ref(false)
const voiceStyleSelectorRef = ref(null)
const voiceStyleDropdownDirection = ref('down')
const openVoiceStyleField = ref(null)
const voiceStyleFieldDropdownDirection = ref('down')
const isVoiceStyleConfirmOpen = ref(false)

// 高级选项折叠状态
const showAdvancedOptions = ref(false)

// 当前选中模型的配置
const currentMusicModelConfig = computed(() => {
  return visibleMusicModels.value.find(model => model.value === selectedMusicModel.value)
})
const isMiniMaxAudio = computed(() => currentMusicModelConfig.value?.provider === 'minimax')
const isFishAudio = computed(() => currentMusicModelConfig.value?.provider === 'fish')
const isRunningHubAudio = computed(() => currentMusicModelConfig.value?.apiType === 'runninghub-audio')
const isLongCatVoiceClone = computed(() => isRunningHubAudio.value && currentMusicModelConfig.value?.actualModel === 'run/ai-app/2040629141267030018')
const isRunningHubMusic = computed(() => isRunningHubAudio.value && (!audioCapability.value || audioCapability.value === 'music'))
const isRunningHubSuno6 = computed(() => isRunningHubMusic.value && (currentMusicModelConfig.value?.sunoV6 || String(currentMusicModelConfig.value?.actualModel || '').includes('suno-v6')))
const sunoV6Operation = computed(() => RUNNINGHUB_SUNO6_OPERATIONS.find(item => item.id === sunoV6Params.operation) || RUNNINGHUB_SUNO6_OPERATIONS[0])
const isRunningHubCustom = computed(() => currentMusicModelConfig.value?.actualModel?.endsWith('/custom'))
const runninghubInputError = computed(() => {
  if (!isRunningHubMusic.value) return ''
  try {
    buildRunningHubMusicInput(currentMusicModelConfig.value, {
      prompt: musicPrompt.value, title: title.value, tags: tags.value,
      makeInstrumental: makeInstrumental.value, webhookUrl: runninghubWebhookUrl.value, ...sunoV6Params
    })
    return ''
  } catch (error) { return error.message }
})
const audioCapability = computed(() => currentMusicModelConfig.value?.kind === 'audio-model' ? currentMusicModelConfig.value.capability : null)
const voiceClonePointsCost = computed(() => {
  const raw = currentMusicModelConfig.value?.voiceClonePointsCost
  if (raw === null || raw === undefined || raw === '') return null
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return null
  // 用户分组倍率：音色复刻/设计成本应用 rate_audio，与后端实际扣费保持一致
  return Math.round(numeric * getUserNodeRate('audio') * 100) / 100
})
const voiceCloneSpaceParams = computed(() => teamStore.getSpaceParams('current'))
const AUDIO_REFERENCE_NODE_TYPES = ['audio-input', 'audio']
const inheritedAudioSource = computed(() => {
  const edge = canvasStore.edges.find(edge => edge.target === props.id && AUDIO_REFERENCE_NODE_TYPES.includes(
    canvasStore.nodes.find(node => node.id === edge.source)?.type
  ))
  if (!edge) return null

  const sourceNode = canvasStore.nodes.find(node => node.id === edge.source)
  const sourceData = sourceNode?.data || {}
  const url = sourceData.output?.url || sourceData.audioUrl || sourceData.audioData || sourceData.previewUrl || ''
  return url ? { edgeId: edge.id, sourceData, url } : null
})
const inheritedAudioUrl = computed(() => inheritedAudioSource.value?.url || '')
const speechProvider = computed(() => {
  const model = currentMusicModelConfig.value
  return model?.value === selectedMusicModel.value && ['seed', 'qwen'].includes(model.provider) ? model.provider : ''
})
const speechOptions = computed(() => props.data.speechOptions?.[speechProvider.value] || {})
const speechBusy = ref(false)
const speechToolbarTarget = ref(null)
async function generateSeedVoicePreview(speaker) {
  const url = await requestSeedVoicePreview(apiClient, {
    ...teamStore.getSpaceParams('current'),
    model: selectedMusicModel.value,
    speaker
  })
  window.dispatchEvent(new CustomEvent('user-info-updated'))
  return url
}

function updateSpeechOptions(patch) {
  canvasStore.updateNodeData(props.id, {
    speechOptions: { ...props.data.speechOptions, [speechProvider.value]: { ...speechOptions.value, ...patch } }
  })
}
async function addSeedAudioReference(file, kind) {
  const tabId = canvasStore.activeTabId
  const { url } = await uploadCanvasMedia(file, kind, { tabId })
  const target = canvasStore.nodes.find(node => node.id === props.id)
  if (canvasStore.activeTabId !== tabId || !target) throw new Error('画布已切换，未连接参考素材')
  const position = {
    x: target.position.x - 450,
    y: target.position.y + canvasStore.edges.filter(edge => edge.target === target.id).length * 200
  }
  const data = kind === 'image'
    ? { nodeRole: 'source', sourceImages: [url] }
    : { status: 'success', output: { type: kind, url },
        ...(kind === 'video' ? { detectAspectRatio: true } : { audioUrl: url }) }
  const selectedId = canvasStore.selectedNodeId
  const source = canvasStore.addNode({
    type: kind + '-input',
    position,
    data: { ...data, title: file.name }
  })
  canvasStore.addEdge({ source: source.id, sourceHandle: 'output', target: target.id, targetHandle: 'input' })
  if (selectedId) canvasStore.selectNode(selectedId)
}

const SPEECH_REFERENCE_TAG = /@(音频|图片|视频|文本|音頻|圖片|視頻|Audio|Image|Picture|Video|Text)[ \t]*(\d+)/gi
const speechReferenceSources = computed(() => {
  const sources = { text: [], audio: [], video: [], image: [] }
  if (!speechProvider.value) return sources
  for (const edge of canvasStore.edges) {
    if (edge.target !== props.id) continue
    const node = canvasStore.nodes.find(n => n.id === edge.source)
    const data = node?.data
    if (!data) continue
    if (['text', 'text-input'].includes(node.type)) {
      const text = stripHtmlToText(data.llmResponse || data.output?.content || data.text)
      if (text) sources.text.push({ text, edgeId: edge.id })
    }
    if (AUDIO_REFERENCE_NODE_TYPES.includes(node.type)) {
      const url = data.output?.url || data.audioUrl || data.audioData || data.previewUrl
      if (url) sources.audio.push({ url, title: data.title, edgeId: edge.id })
    }
    if (speechProvider.value === 'qwen') continue
    if (['video', 'video-input', 'video-gen', 'image-to-video', 'text-to-video', 'video-to-video'].includes(node.type)) {
      const url = getVideoQuickActionSourceUrl(node)
      if (url) sources.video.push({ url, edgeId: edge.id })
    }
    if (['image', 'image-input', 'image-gen', 'text-to-image', 'image-to-image'].includes(node.type)) {
      const url = data.output?.url || data.output?.urls?.[0] || data.sourceImages?.[0] || data.imageUrl
      if (url) sources.image.push({ url, edgeId: edge.id })
    }
  }
  if (speechProvider.value === 'qwen') sources.audio = sources.audio.slice(-1)
  return sources
})
const speechPrompt = computed(() => musicPrompt.value.replace(SPEECH_REFERENCE_TAG, (_, label, index) => {
  const sources = speechReferenceSources.value
  if (/^(文本|Text)$/i.test(label)) return sources.text[Number(index) - 1]?.text || ''
  if (speechProvider.value === 'seed' && /^(音频|音頻|Audio)$/i.test(label) &&
    !['separate', 'video_dubbing'].includes(speechOptions.value.mode) &&
    (sources.audio.length || speechOptions.value.audio || speechOptions.value.speaker)) return '@音频' + Number(index)
  return ''
}))
const speech = computed(() => {
  if (!speechProvider.value) return {}
  const { audio, image, video } = speechReferenceSources.value
  return speechInput(speechProvider.value, speechOptions.value, {
    audio: audio.length > 1 ? audio.map(item => item.url) : audio[0]?.url,
    title: audio[0]?.title, image: image.at(-1)?.url, video: video.at(-1)?.url
  }, speechPrompt.value)
})
const speechReferenceCards = computed(() => {
  const sources = speechReferenceSources.value
  const cards = []
  for (const type of ['video', 'audio', 'image']) {
    const url = speech.value[type]
    if (!url) continue
    const items = sources[type].length ? sources[type] : [{ url }]
    items.forEach((source, index) => {
      cards.push({ ...source, type, index: index + 1, tag: '@' + mentionLabel(type, index + 1, currentLanguage.value) })
    })
  }
  if (speech.value.mode && speech.value.mode !== 'video_dubbing') {
    sources.text.forEach((source, index) => {
      cards.push({ ...source, type: 'text', tag: '@' + mentionLabel('text', index + 1, currentLanguage.value) })
    })
  }
  return cards
})
const speechError = computed(() => {
  const { video, image } = speechReferenceSources.value
  if (speech.value.video && video.length > 1) return '最多使用 1 段参考视频'
  if (speech.value.image && image.length > 1) return '最多使用 1 张参考图片'
  return speechIssue(speech.value)
})
const referenceAudioDuration = ref(null)
const referenceAudioError = ref('')
watch([isLongCatVoiceClone, inheritedAudioUrl], ([enabled, url], _, onCleanup) => {
  referenceAudioDuration.value = null
  referenceAudioError.value = ''
  if (!enabled || !url) return
  const audio = new Audio()
  audio.preload = 'metadata'
  audio.onloadedmetadata = () => {
    referenceAudioDuration.value = Number(audio.duration)
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) referenceAudioError.value = translateUi('uiMessages.ma0d9c2649f33')
  }
  audio.onerror = () => { referenceAudioError.value = translateUi('uiMessages.m541266fc1ffd') }
  audio.src = url
  onCleanup(() => {
    audio.onloadedmetadata = null
    audio.onerror = null
    audio.removeAttribute('src')
    audio.load()
  })
}, { immediate: true })
const longCatVoiceInputError = computed(() => {
  if (!musicPrompt.value.trim()) return translateUi('uiMessages.m11e320cc0935')
  if (musicPrompt.value.length > 500) return translateUi('uiMessages.m070156e15609')
  if (!inheritedAudioUrl.value) return translateUi('uiMessages.m067accae7f26')
  if (referenceAudioError.value) return referenceAudioError.value
  if (referenceAudioDuration.value === null) return translateUi('uiMessages.m82c02a03680e')
  if (referenceAudioDuration.value > 45) return translateUi('uiMessages.m3e574c760160')
  return ''
})
const inheritedVoiceId = computed(() => {
  const sourceData = inheritedAudioSource.value?.sourceData
  return sourceData?.voiceId || sourceData?.voice_id || sourceData?.output?.voiceId || sourceData?.output?.voice_id || ''
})
const DEFAULT_VOICE_CLONE_READING_TEXTS = [
  '每一段影像背后，都藏着一个想被表达的故事。有人记录城市的变化，有人记录家庭的日常，也有人把想象中的世界做成画面。工具的意义，不只是提高效率，更是帮助创作者降低表达的门槛。只要愿意开始，一个普通的想法，也可能变成动人的作品。',
  '清晨的阳光透过窗帘，落在安静的桌面上。请放慢语速，清晰地读出每一个字，让声音自然、稳定，并保留恰到好处的情感起伏。',
  '镜头缓缓推进，城市的灯光在夜色中闪烁。此刻，所有声音都变得遥远，只有心跳格外清晰。我们终会明白，有些旅程不是为了抵达，而是为了重新认识自己。'
]
const voiceCloneReadingTexts = computed(() => {
  const texts = Array.isArray(config.voice_clone_reading_texts)
    ? config.voice_clone_reading_texts.map(text => String(text || '').trim()).filter(Boolean).slice(0, 10)
    : []
  return texts.length ? texts : DEFAULT_VOICE_CLONE_READING_TEXTS
})
const audioPromptPlaceholder = computed(() => {
  if (speechProvider.value) return {
    generate: '示例：用轻快的女声说「欢迎来到周末市集」，背景有轻微的街道人声。',
    video_voiceover: '示例：镜头推近时，旁白说「雨停了，我们出发吧」，随后响起脚步声。',
    video_dubbing: '示例：从节点左侧连接一段有中文对白的视频，将目标语言设为英语，即可生成英文配音。',
    separate: '示例：拆成两条音轨。第一轨只保留对白，第二轨只保留背景音乐。',
    tts: '示例：欢迎来到周末市集。沿着花店旁的小路往前走，就能闻到刚出炉的面包香。',
    design: '输入 15–200 字试听文本，生成后音色将保存到「我的音色」。',
    clone: '添加或连接一段单人录音，输入希望克隆音色朗读的文案。'
  }[speech.value.mode] || '输入需要朗读的文案…'
  if (isRunningHubSuno6.value) return ['custom', 'wild-custom', 'mini-custom'].includes(sunoV6Params.operation) ? translateUi('uiMessages.m7654b6bbc6a1') : sunoV6Params.operation === 'sounds' ? translateUi('uiMessages.m828c651e9461') : translateUi('uiMessages.m010ee4edf33b')
  if (isRunningHubMusic.value) return isRunningHubCustom.value ? translateUi('uiMessages.m7654b6bbc6a1') : translateUi('uiMessages.m868644a5a08a')
  if (isRunningHubAudio.value && audioCapability.value === 'voice_design') return translateUi('uiMessages.m9ba4b1cd90a2')
  if (isRunningHubAudio.value && (audioCapability.value === 'voice_clone' || audioCapability.value === 'tts')) return translateUi('uiMessages.m68947f8c4155')
  if (isMiniMaxAudio.value && audioCapability.value === 'voice_design') return translateUi('uiMessages.m9ba4b1cd90a2')
  if (isMiniMaxAudio.value && audioCapability.value === 'tts') return translateUi('uiMessages.m33b38f169f10')
  if (isFishAudio.value && audioCapability.value === 'voice_design') return translateUi('uiMessages.me7467cec92d9')
  if (isFishAudio.value && audioCapability.value === 'tts') return translateUi('uiMessages.m33b38f169f10')
  if (audioCapability.value === 'voice_design') return translateUi('uiMessages.m940e90c0974a')
  if (audioCapability.value === 'tts') return translateUi('uiMessages.m5cba13c2eb11')
  if (audioCapability.value === 'voice_clone') return translateUi('uiMessages.ma7736d40a5ec')
  return translateUi('uiMessages.m88eb171e3932')
})
const audioPromptLimit = computed(() => {
  if (speechProvider.value === 'seed') return 10000
  if (speechProvider.value === 'qwen') return speech.value.mode === 'design' ? 200 : 5000
  if (isRunningHubSuno6.value) return ['custom', 'wild-custom', 'mini-custom'].includes(sunoV6Params.operation) ? 5000 : 3000
  if (isRunningHubMusic.value) return isRunningHubCustom.value ? 5000 : 400
  if (isRunningHubAudio.value) return 500
  if (isMiniMaxAudio.value && audioCapability.value === 'voice_design') return 500
  if (isMiniMaxAudio.value && audioCapability.value === 'tts') return 50000
  if (isFishAudio.value && audioCapability.value === 'voice_design') return 150
  if (isFishAudio.value && audioCapability.value === 'tts') return 50000
  return 4100
})
const canGenerateCurrentAudio = computed(() => {
  if (!currentMusicModelConfig.value) return false
  if (speechProvider.value) return !speechBusy.value && !speechError.value
  if (isLongCatVoiceClone.value) return !longCatVoiceInputError.value
  if (isRunningHubMusic.value) return !runninghubInputError.value
  if (isRunningHubAudio.value && audioCapability.value === 'voice_design') return !!musicPrompt.value.trim() && !!voiceDesignStyle.value.trim() && musicPrompt.value.length <= audioPromptLimit.value
  if (isRunningHubAudio.value && audioCapability.value === 'voice_clone') return !!musicPrompt.value.trim() && !!inheritedAudioUrl.value
  if (isRunningHubAudio.value && audioCapability.value === 'tts') return !!musicPrompt.value.trim() && !!(inheritedAudioUrl.value || selectedVoicePreset.value?.previewUrl)
  if (isMiniMaxAudio.value && audioCapability.value === 'voice_design') {
    return !!musicPrompt.value.trim() && !!voiceDesignStyle.value.trim() && musicPrompt.value.length <= audioPromptLimit.value
  }
  if (isMiniMaxAudio.value && audioCapability.value === 'tts') {
    return !!musicPrompt.value.trim() && !!selectedVoicePreset.value?.sourceVoice && musicPrompt.value.length <= audioPromptLimit.value
  }
  if (isFishAudio.value && audioCapability.value === 'voice_design') {
    return !!voiceDesignStyle.value.trim() && musicPrompt.value.length <= audioPromptLimit.value
  }
  if (isFishAudio.value && audioCapability.value === 'tts') {
    return !!musicPrompt.value.trim() && musicPrompt.value.length <= audioPromptLimit.value
  }
  if (audioCapability.value) return true
  return !!musicPrompt.value.trim()
})

watch(audioCapability, (capability) => {
  if (!['voice_design', 'voice_clone'].includes(capability)) {
    isVoiceStyleDropdownOpen.value = false
  }
})

watch(selectedVoicePreset, preset => {
  canvasStore.updateNodeData(props.id, { selectedVoicePreset: preset ? { ...preset } : null })
})

function formatModelAvgDuration(modelName) {
  const seconds = modelStatsStore.getAudioModelAvgDurationSeconds(modelName)
  return seconds === null ? '' : `${seconds}s`
}

function formatModelSuccessRate(modelName) {
  const rate = modelStatsStore.getAudioModelRate(modelName)
  return rate === null ? '100%' : `${Math.round(rate * 100)}%`
}

// 音乐生成积分消耗（生成2首歌）
const musicPointsCost = computed(() => {
  const model = currentMusicModelConfig.value
  if (model?.provider === 'seed' || model?.provider === 'qwen') {
    const points = model.provider === 'seed' ? model.pointsCost : calculateAudioPointsCost(model.pointsCost, speechPrompt.value)
    return Math.round(points * getUserNodeRate('audio') * 100) / 100
  }
  const cost = currentMusicModelConfig.value?.pointsCost || 20
  if (isRunningHubSuno6.value) {
    const usd = Number(sunoV6Operation.value?.usd)
    const rate = Number(currentMusicModelConfig.value?.usdToCny) || 6.6681
    const base = Number.isFinite(usd) ? Math.ceil(usd * rate * 15) : Number(cost)
    const maxable = ['custom', 'wild-custom', 'mini-custom', 'inspo', 'upload-cover', 'extend', 'cover', 'upload-extend', 'add-instrumental', 'add-vocals', 'replace-section', 'add-stem', 'mashup', 'sample'].includes(sunoV6Params.operation)
    const priced = maxable && (sunoV6Params.maxMode === true || sunoV6Params.maxMode === 'true') ? base * 2 : base
    return Math.round(priced * getUserNodeRate('audio') * 100) / 100
  }
  const base = isRunningHubAudio.value
    ? (currentMusicModelConfig.value?.pricingMode === 'per_character'
        ? calculateAudioPointsCost(currentMusicModelConfig.value?.pointsCost, musicPrompt.value)
        : Number(currentMusicModelConfig.value?.pointsCost) || 0)
    : (isMiniMaxAudio.value || isFishAudio.value) && audioCapability.value === 'voice_design'
    ? cost
    : (audioCapability.value
        ? calculateAudioPointsCost(cost, musicPrompt.value)
        : cost * 2)
  // 用户分组倍率：音频预估积分应用 rate_audio，与后端实际扣费保持一致
  return isRunningHubAudio.value
    ? Math.round(base * getUserNodeRate('audio') * 100) / 100
    : Math.round(base * getUserNodeRate('audio') * 100) / 100
})

function formatAudioErrorMessage(message) {
  return formatVideoNodeErrorMessage(message || translateUi('canvas.audioNode.generateFailed'))
}

function getAudioProcessingTimingData(data = props.data) {
  return {
    processingStartedAt: data?.processingStartedAt,
    created_at: data?.created_at,
    createdAt: data?.createdAt
  }
}

function audioProcessingElapsedText(data = props.data) {
  return formatVideoGenerationElapsed(getVideoGenerationElapsedSeconds(getAudioProcessingTimingData(data), elapsedTimeNow.value))
}

// 用户积分
const userPoints = computed(() => {
  if (!userInfo?.value) return 0
  return getTotalUserPoints(userInfo.value)
})

// 继承的数据（来自上游节点）
const inheritedText = computed(() => props.data.inheritedData?.content || '')

const highlightedMusicPromptSegments = computed(() => {
  if (!musicPrompt.value) return []
  const segments = []
  const regex = speechProvider.value ? SPEECH_REFERENCE_TAG : /@(音频|音頻|Audio)[ \t]*(\d+)/gi
  let lastIndex = 0
  for (const match of musicPrompt.value.matchAll(regex)) {
    if (match.index > lastIndex) {
      segments.push({
        text: musicPrompt.value.slice(lastIndex, match.index),
        start: lastIndex,
        end: match.index,
        isTag: false
      })
    }
    const media = speechProvider.value
      ? speechReferenceCards.value.find(reference =>
          reference.tag === '@' + mentionLabel(mentionType(match[1]), Number(match[2]), currentLanguage.value))
      : match[2] === '1' && inheritedAudioUrl.value ? { type: 'audio', url: inheritedAudioUrl.value } : null
    segments.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isTag: true,
      media: media?.type === 'text' ? { ...media, type: 'file' } : media
    })
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < musicPrompt.value.length) {
    segments.push({
      text: musicPrompt.value.slice(lastIndex),
      start: lastIndex,
      end: musicPrompt.value.length,
      isTag: false
    })
  }
  return segments
})

// 监听继承数据，自动填充到提示词
watch(inheritedText, (newText, previousText) => {
  if (newText && (!musicPrompt.value || musicPrompt.value === previousText)) {
    musicPrompt.value = newText
  }
}, { immediate: true })

// 监听音乐生成参数变化，保存到节点数据
watch([selectedMusicModel, customMode, title, tags, negativeTags, makeInstrumental, voiceDialect, voiceAgeGender, voiceTexture, voicePace, voiceMood, voiceArticulation, voiceDelivery, voiceIntensity, voiceCustomDescription, voiceDesignStyle, savedVoiceStyles],
  ([model, mode, t, tgs, ntgs, inst, dialect, ageGender, texture, pace, mood, articulation, delivery, intensity, customDescription, style, savedStyles]) => {
    canvasStore.updateNodeData(props.id, {
      musicModel: model,
      customMode: mode,
      title: t,
      tags: tgs,
      negativeTags: ntgs,
      makeInstrumental: inst,
      voiceDialect: dialect,
      voiceAgeGender: ageGender,
      voiceTexture: texture,
      voicePace: pace,
      voiceMood: mood,
      voiceArticulation: articulation,
      voiceDelivery: delivery,
      voiceIntensity: intensity,
      voiceCustomDescription: customDescription,
      voiceStyle: style,
      savedVoiceStyles: savedStyles
    })
  }
)

watch(runninghubWebhookUrl, value => {
  canvasStore.updateNodeData(props.id, { runninghubWebhookUrl: value })
})

watch(sunoV6Params, value => {
  canvasStore.updateNodeData(props.id, {
    sunoV6Operation: value.operation, sourceTaskId: value.sourceTaskId, sourceTaskIds: value.sourceTaskIds,
    audioUrlInput: value.audioUrl, audioUrls: value.audioUrls, audioIndex: value.audioIndex, audioIndexes: value.audioIndexes,
    startS: value.startS, endS: value.endS, continueAt: value.continueAt, infillLyrics: value.infillLyrics,
    soundType: value.soundType, bpm: value.bpm, musicalKey: value.musicalKey, version: value.version, customModelId: value.customModelId, custom: value.custom, instrumental: value.instrumental,
    gptDescription: value.gptDescription, audioFormat: value.audioFormat, styleWeight: value.styleWeight, weirdness: value.weirdness,
    audioWeight: value.audioWeight, vocalGender: value.vocalGender, variety: value.variety, maxMode: value.maxMode, autoLyrics: value.autoLyrics,
    personaId: value.personaId, duration: value.duration
  })
}, { deep: true })

// 切换模型下拉框
function toggleMusicModelDropdown(event) {
  event.stopPropagation()
  if (!visibleMusicModels.value.length) return
  
  // 计算下拉方向
  if (musicModelSelectorRef.value) {
    const rect = musicModelSelectorRef.value.getBoundingClientRect()
    const viewportHeight = window.innerHeight
    const dropdownHeight = 200

    if (rect.bottom + dropdownHeight > viewportHeight && rect.top > dropdownHeight) {
      dropdownDirection.value = 'up'
    } else {
      dropdownDirection.value = 'down'
    }
  }
  
  const nextOpen = !isMusicModelDropdownOpen.value
  if (nextOpen) {
    const selectedGroup = audioModelGroups.value.find(group =>
      group.models.some(model => model.value === selectedMusicModel.value)
    )
    selectedAudioGroup.value = selectedGroup?.value || audioModelGroups.value[0]?.value || ''
  }
  isMusicModelDropdownOpen.value = nextOpen
  if (nextOpen) isVoiceStyleDropdownOpen.value = false
}

function toggleVoiceStyleDropdown(event) {
  event.stopPropagation()
  const nextOpen = !isVoiceStyleDropdownOpen.value
  if (nextOpen) {
    const rect = voiceStyleSelectorRef.value?.getBoundingClientRect()
    const dropdownHeight = 560
    voiceStyleDropdownDirection.value = rect && rect.bottom + dropdownHeight > window.innerHeight && rect.top > dropdownHeight
      ? 'up'
      : 'down'
    isMusicModelDropdownOpen.value = false
  }
  isVoiceStyleDropdownOpen.value = nextOpen
}

function resetVoiceDesignStyle() {
  voiceDialect.value = ''
  voiceAgeGender.value = ''
  voiceTexture.value = ''
  voicePace.value = ''
  voiceMood.value = ''
  voiceArticulation.value = ''
  voiceDelivery.value = ''
  voiceIntensity.value = ''
  voiceCustomDescription.value = ''
  openVoiceStyleField.value = null
}

function toggleVoiceStyleFieldDropdown(field, event) {
  event.stopPropagation()
  const nextOpen = openVoiceStyleField.value !== field
  if (nextOpen) {
    const rect = event.currentTarget?.getBoundingClientRect()
    const dropdownHeight = 260
    voiceStyleFieldDropdownDirection.value = rect && rect.bottom + dropdownHeight > window.innerHeight && rect.top > dropdownHeight
      ? 'up'
      : 'down'
  }
  openVoiceStyleField.value = nextOpen ? field : null
}

function getVoiceStyleFieldValue(field) {
  if (field === 'dialect') return voiceDialect.value
  if (field === 'ageGender') return voiceAgeGender.value
  if (field === 'texture') return voiceTexture.value
  if (field === 'pace') return voicePace.value
  if (field === 'mood') return voiceMood.value
  if (field === 'articulation') return voiceArticulation.value
  if (field === 'delivery') return voiceDelivery.value
  if (field === 'intensity') return voiceIntensity.value
  return ''
}

function selectVoiceStyleField(field, value) {
  if (field === 'dialect') voiceDialect.value = value
  if (field === 'ageGender') voiceAgeGender.value = value
  if (field === 'texture') voiceTexture.value = value
  if (field === 'pace') voicePace.value = value
  if (field === 'mood') voiceMood.value = value
  if (field === 'articulation') voiceArticulation.value = value
  if (field === 'delivery') voiceDelivery.value = value
  if (field === 'intensity') voiceIntensity.value = value
  openVoiceStyleField.value = null
}

function resetVoiceDesignField(field) {
  selectVoiceStyleField(field, '')
}

function getCurrentVoiceDesignStyle() {
  return {
    dialect: voiceDialect.value,
    ageGender: voiceAgeGender.value,
    texture: voiceTexture.value,
    pace: voicePace.value,
    mood: voiceMood.value,
    articulation: voiceArticulation.value,
    delivery: voiceDelivery.value,
    intensity: voiceIntensity.value,
    customDescription: voiceCustomDescription.value
  }
}

function saveVoiceDesignStyle() {
  if (!voiceDesignStyle.value || savedVoiceStyles.value.length >= 10) return
  const name = voiceStyleSaveName.value.trim() || translateUi('uiMessages.mc0fdb0b3bb58', { value1: (savedVoiceStyles.value.length + 1) })
  savedVoiceStyles.value = [
    ...savedVoiceStyles.value,
    { id: `voice-style-${Date.now()}`, name, ...getCurrentVoiceDesignStyle() }
  ]
  voiceStyleSaveName.value = ''
}

function applySavedVoiceDesignStyle(style) {
  voiceDialect.value = style.dialect
  voiceAgeGender.value = style.ageGender
  voiceTexture.value = style.texture
  voicePace.value = style.pace
  voiceMood.value = style.mood
  voiceArticulation.value = style.articulation
  voiceDelivery.value = style.delivery
  voiceIntensity.value = style.intensity
  voiceCustomDescription.value = style.customDescription
  openVoiceStyleField.value = null
}

async function removeSavedVoiceDesignStyle(style) {
  isVoiceStyleConfirmOpen.value = true
  try {
    const confirmed = await showConfirm(translateUi('uiMessages.m8247577603bd', { value1: (style.name) }), translateUi('uiMessages.m99002fa57bf4'), {
      detail: translateUi('uiMessages.m0e31f4514beb'),
      confirmText: translateUi('canvas.delete')
    })
    if (confirmed) savedVoiceStyles.value = savedVoiceStyles.value.filter(item => item.id !== style.id)
  } finally {
    isVoiceStyleConfirmOpen.value = false
  }
}

// 选择模型
function selectMusicModel(modelValue) {
  selectedMusicModel.value = modelValue
  const selectedGroup = audioModelGroups.value.find(group => group.models.some(model => model.value === modelValue))
  selectedAudioGroup.value = selectedGroup?.value || selectedAudioGroup.value
  isMusicModelDropdownOpen.value = false
  // 保存到节点数据
  canvasStore.updateNodeData(props.id, { musicModel: modelValue })
}

function selectVoicePreset(voice) {
  selectedVoicePreset.value = voice
  showVoicePresetPicker.value = false
}

// 点击外部关闭下拉框
function handleMusicModelDropdownClickOutside(event) {
  if (!event.target.closest('.model-selector')) {
    isMusicModelDropdownOpen.value = false
  }
  if (!event.target.closest('.speech-tone-toolbar')) {
    isSpeechToneMenuOpen.value = false
    isSpeechPauseMenuOpen.value = false
    isParalinguisticMenuOpen.value = false
  }
  if (!event.target.closest('.voice-style-selector') && !isVoiceStyleConfirmOpen.value) {
    isVoiceStyleDropdownOpen.value = false
    openVoiceStyleField.value = null
  }
}

// 处理下拉列表滚轮事件
function handleDropdownWheel(event) {
  event.stopPropagation()
}

// 生成音乐
async function handleGenerateMusic() {
  if (!currentMusicModelConfig.value) return
  if (audioCapability.value) {
    await handleGenerateCozeAudio()
    return
  }
  // 检查积分
  if (userPoints.value < musicPointsCost.value) {
    await showInsufficientPointsDialog(musicPointsCost.value, userPoints.value, 1)
    return
  }

  // 检查输入
  if (!musicPrompt.value.trim()) {
    await showAlert(translateUi('uiMessages.me5b153b9448b'), translateUi('common.info'))
    return
  }

  // 自定义模式下必须填写歌名
  if (customMode.value && !title.value.trim()) {
    await showAlert(translateUi('uiMessages.m1bdcd2f5cb56'), translateUi('common.info'))
    return
  }

  const submitFingerprint = buildCanvasSubmitFingerprint({
    nodeId: props.id,
    nodeType: 'audio',
    prompt: musicPrompt.value,
    model: selectedMusicModel.value,
    customMode: customMode.value,
    title: title.value,
    tags: tags.value,
    negativeTags: negativeTags.value,
    makeInstrumental: makeInstrumental.value
  })
  const duplicateResult = duplicateSubmitGuard.check(submitFingerprint)
  if (duplicateResult.blocked) {
    await showAlert(duplicateResult.message, translateUi('uiMessages.m5f0dcd88953e'))
    return
  }

  isGeneratingMusic.value = true

  const targetNode = props.data.status === 'processing'
    ? canvasStore.duplicateNodeWithIncomingEdges(props.id, { offset: { x: 40, y: 40 } })
    : null
  const targetNodeId = targetNode?.id || props.id

  // 更新节点状态，保存所有参数
  canvasStore.updateNodeData(targetNodeId, {
    status: 'processing',
    processingStartedAt: Date.now(),
    audioUrl: null,
    audioData: null,
    output: null,
    imageUrl: null,
    videoUrl: null,
    error: null,
    musicPrompt: musicPrompt.value,
    musicModel: selectedMusicModel.value,
    customMode: customMode.value,
    title: title.value,
    tags: tags.value,
    negativeTags: negativeTags.value,
    makeInstrumental: makeInstrumental.value
  })

  try {
    // 调试日志：确认发送前的参数值
    console.log('[AudioNode] 发送参数:', {
      customMode: customMode.value,
      title: title.value,
      tags: tags.value,
      promptLength: musicPrompt.value?.length,
      makeInstrumental: makeInstrumental.value
    })

    const spaceParams = teamStore.getSpaceParams('current')
    
    const requestBody = {
      custom_mode: customMode.value ? '1' : '0',
      prompt: musicPrompt.value,
      model: selectedMusicModel.value,
      make_instrumental: makeInstrumental.value ? '1' : '0',
      spaceType: spaceParams.spaceType,
      ...(spaceParams.teamId ? { teamId: spaceParams.teamId } : {})
    }

    // 自定义模式下才发送title（必填）
    if (customMode.value && title.value) {
      requestBody.title = title.value
    }

    // tags和negative_tags无论哪种模式都可以发送
    if (tags.value) {
      requestBody.tags = tags.value
    }
    if (negativeTags.value) {
      requestBody.negative_tags = negativeTags.value
    }

    const response = await apiClient.post('/api/music/generate', requestBody)
    
    console.log('[AudioNode] 音乐生成任务已提交:', response)
    
    const taskIds = response.task_ids || []
    
    // 保存任务ID到节点数据
    canvasStore.updateNodeData(targetNodeId, {
      taskIds,
      status: 'processing',
      processingStartedAt: Date.now()
    })
    
    // 任务提交成功，立即恢复按钮状态
    isGeneratingMusic.value = false
    
    // 开始轮询任务状态
    pollMusicStatus(targetNodeId, taskIds)
    
  } catch (error) {
    console.error('[AudioNode] 音乐生成失败:', error)
    if (isPromptSafetyBlockedError(error)) {
      const dialog = buildPromptSafetyDialog(error)
      canvasStore.updateNodeData(targetNodeId, {
        status: 'error',
        error: dialog.message
      })
      await showAlert(dialog.message, dialog.title, dialog.detail)
      isGeneratingMusic.value = false
      return
    }
    canvasStore.updateNodeData(targetNodeId, {
      status: 'error',
      error: formatAudioErrorMessage(error.response?.data?.message || error.response?.data?.error || error.message || translateUi('canvas.audioNode.generateFailed'))
    })
    isGeneratingMusic.value = false
  }
}

async function handleGenerateCozeAudio() {
  if (!canGenerateCurrentAudio.value) {
    const message = speechProvider.value ? speechError.value : isLongCatVoiceClone.value ? longCatVoiceInputError.value
      : isRunningHubMusic.value ? runninghubInputError.value
      : isMiniMaxAudio.value && audioCapability.value === 'voice_design'
      ? translateUi('uiMessages.me71bdcb4a01c')
      : isFishAudio.value && audioCapability.value === 'voice_design'
        ? translateUi('uiMessages.mebd3596d060f')
      : isMiniMaxAudio.value && audioCapability.value === 'tts'
        ? translateUi('uiMessages.m992f10df173a')
        : audioCapability.value === 'voice_clone'
      ? translateUi('uiMessages.m0c54a52dcca9')
      : audioCapability.value === 'tts'
        ? translateUi('uiMessages.md95193ea7c82')
        : translateUi('uiMessages.m2c47ab5d1cbc')
    await showAlert(message, translateUi('common.info'))
    return
  }
  if (userPoints.value < musicPointsCost.value) {
    await showInsufficientPointsDialog(musicPointsCost.value, userPoints.value, 1)
    return
  }

  const targetNode = props.data.status === 'processing'
    ? canvasStore.duplicateNodeWithIncomingEdges(props.id, { offset: { x: 40, y: 40 } })
    : null
  const targetNodeId = targetNode?.id || props.id
  const provider = currentMusicModelConfig.value?.provider
  const isSpeech = provider === 'seed' || provider === 'qwen'
  const audioProvider = isRunningHubAudio.value ? 'runninghub' : isMiniMaxAudio.value ? 'minimax' : isFishAudio.value ? 'fish' : provider || 'coze'
  const modelName = selectedMusicModel.value
  const sourceTab = canvasStore.activeTabId
  isGeneratingMusic.value = true
  canvasStore.updateNodeData(targetNodeId, {
    status: 'processing', processingStartedAt: Date.now(), error: null, output: null, audioUrl: null,
    ...(isSpeech ? { audioData: null, taskId: null } : {}),
    ...(props.data.speechResult ? { speechResult: null } : {}),
    ...(isRunningHubAudio.value ? { audioData: null, runninghubMusicResults: [] } : {})
  })
  try {
    const spaceParams = teamStore.getSpaceParams('current')
    const body = {
      model: selectedMusicModel.value,
      spaceType: spaceParams.spaceType,
      ...(spaceParams.teamId ? { teamId: spaceParams.teamId } : {})
    }
    if (isSpeech) {
      const input = speech.value
      Object.assign(body, input.musicReference ? await prepareMusicReference(input) : input)
      if (input.mode === 'clone') {
        body.wav = await cloneSample(input.audio)
        delete body.audio
      }
    } else if (isRunningHubMusic.value) {
      Object.assign(body, buildRunningHubMusicInput(currentMusicModelConfig.value, {
        prompt: musicPrompt.value, title: title.value, tags: tags.value,
        makeInstrumental: makeInstrumental.value, webhookUrl: runninghubWebhookUrl.value, ...sunoV6Params
      }))
    } else if (isRunningHubAudio.value && audioCapability.value === 'voice_design') {
      body.prompt = musicPrompt.value
      body.preview_text = musicPrompt.value
      body.style = voiceDesignStyle.value
    } else if (isRunningHubAudio.value && audioCapability.value === 'voice_clone') {
      body.prompt = musicPrompt.value
      if (!isLongCatVoiceClone.value) body.style = voiceDesignStyle.value
      body.reference_audio_url = inheritedAudioUrl.value
    } else if (isRunningHubAudio.value && audioCapability.value === 'tts') {
      body.text = musicPrompt.value
      body.reference_audio_url = inheritedAudioUrl.value || selectedVoicePreset.value?.previewUrl || ''
    } else if (isMiniMaxAudio.value && audioCapability.value === 'voice_design') {
      body.prompt = voiceDesignStyle.value
      body.preview_text = musicPrompt.value
    } else if (isMiniMaxAudio.value && audioCapability.value === 'tts') {
      body.text = musicPrompt.value
      body.voice_id = selectedVoicePreset.value?.sourceVoice
    } else if (isFishAudio.value && audioCapability.value === 'voice_design') {
      body.prompt = voiceDesignStyle.value
      body.preview_text = musicPrompt.value
    } else if (isFishAudio.value && audioCapability.value === 'tts') {
      body.text = musicPrompt.value
      if (selectedVoicePreset.value?.sourceVoice) body.voice_id = selectedVoicePreset.value.sourceVoice
    } else if (audioCapability.value === 'voice_design') {
      body.prompt = musicPrompt.value
      body.style = voiceDesignStyle.value
    } else if (audioCapability.value === 'voice_clone') {
      body.prompt = musicPrompt.value
      body.reference_audio_url = inheritedAudioUrl.value
    } else {
      body.text = musicPrompt.value
      if (inheritedAudioUrl.value) {
        body.reference_audio_url = inheritedAudioUrl.value
      } else if (selectedVoicePreset.value?.previewUrl) {
        body.reference_audio_url = selectedVoicePreset.value.previewUrl
        body.reference_audio_text = selectedVoicePreset.value.transcript
      } else if (inheritedVoiceId.value) {
        body.voice_id = inheritedVoiceId.value
      }
    }
    const response = await apiClient.post('/api/audio/generate', body)
    const taskData = {
      taskId: response.task_id,
      taskType: 'audio-generation',
      status: 'processing',
      processingStartedAt: Date.now(),
      audioProvider,
      audioModel: modelName,
      audioCapability: isSpeech ? response.capability : audioCapability.value,
      canSaveDesignedVoice: false,
      designedVoiceSaved: false
    }
    if (sourceTab !== canvasStore.activeTabId) {
      canvasStore.updateInactiveWorkflowTabNodeData(targetNodeId, taskData, sourceTab)
      return
    }
    canvasStore.updateNodeData(targetNodeId, taskData)
    pollCozeAudioStatus(targetNodeId, response.task_id)
  } catch (error) {
    const failed = { status: 'error', error: formatAudioErrorMessage(error.response?.data?.error || error.message) }
    if (sourceTab === canvasStore.activeTabId) canvasStore.updateNodeData(targetNodeId, failed)
    else canvasStore.updateInactiveWorkflowTabNodeData(targetNodeId, failed, sourceTab)
  } finally {
    isGeneratingMusic.value = false
  }
}

async function pollCozeAudioStatus(nodeId, taskId) {
  const current = canvasStore.nodes.find(node => node.id === nodeId)?.data
  if (current?.taskId !== taskId) return
  try {
    const response = await apiClient.get(`/api/audio/query/${taskId}`, { seedAudio: ['seed-audio', 'qwen-tts'].includes(current.audioModel) })
    if (canvasStore.nodes.find(node => node.id === nodeId)?.data?.taskId !== taskId) return
    if (response.status === 'failed') {
      canvasStore.updateNodeData(nodeId, { status: 'error', error: response.data?.error_message || translateUi('uiMessages.mda11b5d15a13') })
      return
    }
    if (response.status !== 'completed') {
      setTimeout(() => pollCozeAudioStatus(nodeId, taskId), 3000)
      return
    }
    const data = response.data || {}
    const url = data.audio_url || data.preview_url
    const generatedNodeData = canvasStore.nodes.find(node => node.id === nodeId)?.data || {}
    if (generatedNodeData.audioProvider === 'seed' && generatedNodeData.audioCapability === 'separate') {
      applySeedToolResult(canvasStore, nodeId, data)
      window.dispatchEvent(new CustomEvent('user-info-updated'))
      return
    }
    canvasStore.updateNodeData(nodeId, {
      status: 'success',
      audioUrl: url,
      audioData: url,
      ...(['seed', 'qwen'].includes(generatedNodeData.audioProvider) ? {
        speechResult: { results: data.results, video_url: data.video_url, subtitle_url: data.subtitle_url, voice_id: data.voice_id }
      } : {}),
      ...(generatedNodeData.audioProvider === 'runninghub' ? { runninghubMusicResults: data.results || [] } : {}),
      voiceId: data.voice_id || null,
      audioProvider: generatedNodeData.audioProvider || currentMusicModelConfig.value?.provider || 'coze',
      audioModel: generatedNodeData.audioModel || selectedMusicModel.value,
      audioCapability: generatedNodeData.audioCapability || audioCapability.value,
      canSaveDesignedVoice: ['minimax', 'fish', 'runninghub'].includes(generatedNodeData.audioProvider) && generatedNodeData.audioCapability === 'voice_design',
      designedVoiceSaved: false,
      output: {
        type: 'audio',
        url,
        voiceId: data.voice_id || null,
        capability: data.capability
      }
    })
    window.dispatchEvent(new CustomEvent('user-info-updated'))
  } catch (error) {
    setTimeout(() => pollCozeAudioStatus(nodeId, taskId), 3000)
  }
}

function selectRunningHubMusicResult(result) {
  if (!result?.audio_url) return
  canvasStore.updateNodeData(props.id, {
    audioUrl: result.audio_url, audioData: result.audio_url,
    output: { ...props.data.output, type: 'audio', url: result.audio_url, title: result.title }
  })
}

const isSavingDesignedVoice = ref(false)

async function saveDesignedVoice() {
  if (!props.data?.taskId || isSavingDesignedVoice.value) return
  isSavingDesignedVoice.value = true
  try {
    await apiClient.post('/api/audio/user-voices/from-design', { task_id: props.data.taskId })
    canvasStore.updateNodeData(props.id, { designedVoiceSaved: true })
    await showAlert(translateUi('uiMessages.mf7fc9cb292d5'), translateUi('uiMessages.me05ddf992cc5'))
  } catch (error) {
    await showAlert(error.response?.data?.error || error.message || translateUi('uiMessages.mc1f700188fa8'), translateUi('errors.saveFailed'))
  } finally {
    isSavingDesignedVoice.value = false
  }
}

// 轮询音乐生成状态
async function pollMusicStatus(nodeId, taskIds) {
  const startTime = Date.now()
  const maxDuration = 15 * 60 * 1000 // 15分钟超时
  const pollInterval = 3000 // 3秒轮询一次
  
  const poll = async () => {
    const elapsed = Date.now() - startTime
    const elapsedMinutes = Math.floor(elapsed / 60000)
    const elapsedSeconds = Math.floor((elapsed % 60000) / 1000)
    
    // 15分钟超时
    if (elapsed >= maxDuration) {
      canvasStore.updateNodeData(nodeId, {
        status: 'timeout',
        error: translateUi('uiMessages.maf3f083e5169')
      })
      console.log('[AudioNode] 音乐生成超时')
      return
    }
    
    // 更新进度显示
    canvasStore.updateNodeData(nodeId, {
      progress: translateUi('uiMessages.m69271567c051', { value1: (elapsedMinutes), value2: (elapsedSeconds.toString().padStart(2, '0')) })
    })
    
    try {
      const promises = taskIds.map(taskId =>
        apiClient.get(`/api/music/query/${taskId}`)
      )
      
      const responses = await Promise.all(promises)
      // apiClient 直接返回数据，不是 { data: ... } 格式
      const results = responses.map(r => ({ status: r.status, data: r.data || r }))
      
      console.log('[AudioNode] 轮询结果:', results)
      
      const allCompleted = results.every(r => r.status === 'completed')
      const anyFailed = results.some(r => r.status === 'failed')
      const anyStreaming = results.some(r => r.status === 'streaming')
      
      if (anyFailed) {
        const failedResult = results.find(r => r.status === 'failed')
        canvasStore.updateNodeData(nodeId, {
          status: 'error',
          error: formatAudioErrorMessage(failedResult.data?.error_message || failedResult.data?.message || translateUi('canvas.audioNode.generateFailed')),
          progress: null
        })
        console.log('[AudioNode] 音乐生成失败')
      } else if (allCompleted) {
        // 完成后更新节点数据
        const firstResult = results[0]
        const songData = firstResult.data
        const songTitle = songData.title || translateUi('uiMessages.m69ca6cf2003b')
        canvasStore.updateNodeData(nodeId, {
          status: 'success',
          musicHistory: results.map(r => r.data),
          audioUrl: songData.audio_url || songData.audio_stream_url,
          audioData: songData.audio_url || songData.audio_stream_url,
          title: songTitle,
          label: songTitle, // 自动更新节点标签为歌曲名称
          imageUrl: songData.image_large_url || songData.image_url,
          videoUrl: songData.video_url,
          progress: null,
          output: {
            type: 'audio',
            url: songData.audio_url || songData.audio_stream_url
          }
        })
        // 同步更新本地标签显示
        localLabel.value = songTitle
        console.log('[AudioNode] ✅ 音乐生成完成:', songTitle)
        // 刷新用户积分
        window.dispatchEvent(new CustomEvent('user-info-updated'))
      } else if (anyStreaming) {
        // 流式状态：音频预览就绪
        const streamingResult = results.find(r => r.status === 'streaming')
        canvasStore.updateNodeData(nodeId, {
          status: 'streaming',
          audioUrl: streamingResult.data?.audio_url,
          title: streamingResult.data?.title,
          imageUrl: streamingResult.data?.image_url
        })
        console.log('[AudioNode] 音乐流式预览就绪')
        setTimeout(poll, pollInterval)
      } else {
        // 还在队列中
        setTimeout(poll, pollInterval)
      }
      
    } catch (error) {
      console.error('[AudioNode] 轮询失败:', error)
      // 网络错误继续重试
      setTimeout(poll, pollInterval)
    }
  }
  
  poll()
}

// 音频提示词引用
const assetPopup = ref(null)
const musicMention = ref(null)
const musicMentionIndex = ref(0)
const musicMentionItems = computed(() => {
  if (!speechProvider.value) return inheritedAudioUrl.value
    ? [{ type: 'audio', label: mentionLabel('audio', 1, currentLanguage.value), url: inheritedAudioUrl.value }] : []
  return speechReferenceCards.value.map(card => ({
    ...card,
    label: card.tag,
    sourceId: canvasStore.edges.find(edge => edge.id === card.edgeId)?.source
  }))
})
const musicAssetTypes = computed(() => {
  if (!speechProvider.value) return inheritedAudioUrl.value ? [] : ['audio']
  const input = speech.value
  const types = input.mode === 'video_dubbing' ? [] : ['text']
  if (speechProvider.value === 'seed' && ['generate', 'video_voiceover'].includes(input.mode)) {
    if (input.image) return types
    if (!input.video) types.push('video')
    if (input.mode === 'generate' && !input.audio) types.push('image')
    const voices = input.speaker ? input.speaker.split(/[,，;\n]/).length : 0
    if (speechReferenceCards.value.filter(card => card.type === 'audio').length + voices < 6) types.push('audio')
  } else {
    if ('video' in input && !input.video) types.push('video')
    if ('audio' in input && !input.audio) types.push('audio')
  }
  return types
})

function selectMusicMention(item) {
  const active = musicMention.value
  if (!active) return
  const result = replacePromptEditorMentionText({
    text: musicPrompt.value,
    mentionStart: active.start,
    caret: active.end,
    replacement: item.tag || '@' + item.label,
    appendSpace: true
  })
  musicMention.value = null
  musicPrompt.value = result.text
  promptEditorRenderKey.value++
  nextTick(() => {
    const editor = promptTextareaRef.value
    if (!editor) return
    editor.focus()
    restorePromptEditorSelection(editor, result.cursor, result.cursor)
    autoResizeTextarea()
  })
}

function handleMusicKeyDown(event) {
  if (assetPopup.value?.handleKeydown(event)) return
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    handleGenerateMusic()
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    insertMusicEditorPlainText('\n')
  }
}

// IME 中文输入法 composition 状态：composition 期间浏览器会持续触发 input，
// 此时序列化得到的是临时拼音串、再调用 restorePromptEditorSelection 会破坏 IME 选区，
// 因此必须在 composition 期间直接 return，等 compositionend 后再统一处理一次
let isMusicInputComposing = false

function handleMusicCompositionStart() {
  isMusicInputComposing = true
}

function handleMusicCompositionEnd(event) {
  isMusicInputComposing = false
  handleMusicInput(event)
}

function handleMusicBeforeInput(event) {
  if (isMusicInputComposing || !selectPromptMentionForDeletion(event)) return
  event.preventDefault()
  musicMention.value = null
  insertMusicEditorPlainText('')
}

function handleMusicInput(event) {
  if (isMusicInputComposing || event?.isComposing) return
  const editor = event.target
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  const selectionRange = getPromptEditorSelectionRange(editor)
  const text = serializePromptEditorContent(editor)
  const selection = editor.ownerDocument?.getSelection()
  if (selection?.rangeCount) {
    const active = getActivePromptMentionRange(text, selectionRange.start, { completedPattern: /^(?:视频|图片|音频|文本|視頻|圖片|音頻|Video|Picture|Image|Audio|Text)[ \t]*\d/i })
    musicMentionIndex.value = 0
    musicMention.value = active && {
      ...active,
      position: getMentionPopupPosition({
        caretRect: selection.getRangeAt(0).getBoundingClientRect(),
        fallbackRect: editor.getBoundingClientRect()
      })
    }
  }
  const wasNonEmpty = !!musicPrompt.value
  if (text !== musicPrompt.value) {
    musicPrompt.value = text
  }
  autoResizeTextarea()
  const shouldRemountEditor = hasPromptEditorOrphanTextNodes(editor) || hasBrokenPromptSegments(editor)

  if (wasNonEmpty && !text.trim()) {
    musicPrompt.value = ''
    promptEditorRenderKey.value += 1
    nextTick(() => {
      const nextEditor = promptTextareaRef.value
      if (nextEditor) {
        nextEditor.focus()
        restorePromptEditorSelection(nextEditor, 0, 0)
      }
    })
    return
  }

  if (shouldRemountEditor) {
    promptEditorRenderKey.value += 1
    nextTick(() => {
      const nextEditor = promptTextareaRef.value
      if (nextEditor) {
        nextEditor.focus()
        restorePromptEditorSelection(nextEditor, selectionRange.start, selectionRange.end)
        nextEditor.scrollTop = scrollPosition.scrollTop
        nextEditor.scrollLeft = scrollPosition.scrollLeft
      }
    })
  } else {
    nextTick(() => {
      removePromptEditorOrphanTextNodes(editor)
      restorePromptEditorSelection(editor, selectionRange.start, selectionRange.end)
      editor.scrollTop = scrollPosition.scrollTop
      editor.scrollLeft = scrollPosition.scrollLeft
    })
  }
}

function handlePromptTranslated(translatedText) {
  musicPrompt.value = translatedText
  promptEditorRenderKey.value += 1
}

function insertMusicEditorPlainText(text) {
  const editor = promptTextareaRef.value
  if (!editor) {
    musicPrompt.value += text
    return
  }
  const currentText = serializePromptEditorContent(editor)
  if (currentText !== musicPrompt.value) {
    musicPrompt.value = currentText
  }
  const { start, end } = getPromptEditorSelectionRange(editor)
  const resultText = currentText.slice(0, start) + text + currentText.slice(end)
  const resultCursor = start + text.length
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  musicPrompt.value = resultText
  promptEditorRenderKey.value += 1
  nextTick(() => {
    const nextEditor = promptTextareaRef.value || editor
    removePromptEditorOrphanTextNodes(nextEditor)
    nextEditor.focus()
    restorePromptEditorSelection(nextEditor, resultCursor, resultCursor)
    autoResizeTextarea()
    nextEditor.scrollTop = scrollPosition.scrollTop
    nextEditor.scrollLeft = scrollPosition.scrollLeft
  })
}

function insertSpeechTone(tone) {
  insertMusicEditorPlainText(tone.token)
  isSpeechToneMenuOpen.value = false
}

function formatSpeechPauseToken(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value <= 0) return ''
  const formattedSeconds = value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
  return `<#${formattedSeconds}#>`
}

function insertSpeechPause(seconds) {
  const token = formatSpeechPauseToken(seconds)
  if (!token) return
  insertMusicEditorPlainText(token)
  customSpeechPauseSeconds.value = ''
  isSpeechPauseMenuOpen.value = false
}

function insertParalinguisticCue(cue) {
  insertMusicEditorPlainText(`（${cue}）`)
  isParalinguisticMenuOpen.value = false
}

function insertAudioReferenceTag() {
  insertSpeechReferenceTag('@' + mentionLabel('audio', 1, currentLanguage.value))
}

function insertSpeechReferenceTag(tag) {
  if (props.data?.readonly) return
  const editor = promptTextareaRef.value
  if (!editor) {
    const prefix = musicPrompt.value && !/[\s\n]$/.test(musicPrompt.value) ? ' ' : ''
    musicPrompt.value += `${prefix}${tag} `
    return
  }

  const currentText = serializePromptEditorContent(editor)
  if (currentText !== musicPrompt.value) {
    musicPrompt.value = currentText
  }
  const { start, end } = getPromptEditorSelectionRange(editor)
  const before = currentText.slice(0, start)
  const after = currentText.slice(end)
  const prefix = before && !/[\s\n]$/.test(before) ? ' ' : ''
  const suffix = !after || !/^[\s\n]/.test(after) ? ' ' : ''
  const resultText = before + prefix + tag + suffix + after
  const resultCursor = start + prefix.length + tag.length + suffix.length
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  musicPrompt.value = resultText
  promptEditorRenderKey.value += 1
  nextTick(() => {
    const nextEditor = promptTextareaRef.value || editor
    removePromptEditorOrphanTextNodes(nextEditor)
    autoResizeTextarea()
    restorePromptEditorSelection(nextEditor, resultCursor, resultCursor)
    nextEditor.scrollTop = scrollPosition.scrollTop
    nextEditor.scrollLeft = scrollPosition.scrollLeft
  })
}

function removeReferenceAudio(event) {
  event?.stopPropagation()
  const edgeId = inheritedAudioSource.value?.edgeId
  if (edgeId) canvasStore.removeEdge(edgeId)
}

function removeSpeechReference(reference) {
  if (props.data?.readonly) return
  if (speechProvider.value === 'seed' && reference.type === 'audio') {
    const index = reference.index
    if (index) musicPrompt.value = musicPrompt.value.replace(SPEECH_REFERENCE_TAG, (tag, label, n) => {
      if (mentionType(label) !== 'audio' || Number(n) < index) return tag
      return Number(n) === index ? '' : '@' + label + (Number(n) - 1)
    })
  }
  if (reference.edgeId) canvasStore.removeEdge(reference.edgeId)
  else updateSpeechOptions({ [reference.type]: '' })
}

function handleSpeechReferenceHover(reference, event) {
  if (!reference?.url) return
  if (reference.type === 'audio') onAudioHoverStart(reference.url, event)
  if (reference.type === 'video') onVideoHoverStart(reference.url, event)
  if (reference.type === 'image') onHoverStart(reference.url, event)
}

// 自动调整文本框高度
function autoResizeTextarea() {
  if (hasManualPromptTextareaSize.value) return

  const textarea = promptTextareaRef.value
  if (!textarea) return
  
  // 重置高度以获取正确的 scrollHeight
  const scrollPosition = { scrollTop: textarea.scrollTop, scrollLeft: textarea.scrollLeft }
  textarea.style.height = 'auto'
  
  // 计算最小高度 (2行约48px) 和最大高度 (8行约200px)
  const minHeight = 48
  const maxHeight = 200
  const newHeight = Math.max(minHeight, Math.min(textarea.scrollHeight, maxHeight))
  
  textarea.style.height = newHeight + 'px'
  textarea.scrollTop = scrollPosition.scrollTop
  textarea.scrollLeft = scrollPosition.scrollLeft
}

function markPromptTextareaResizeIntent(event) {
  if (isTextareaResizeHandlePointer(event, promptTextareaRef.value)) {
    hasManualPromptTextareaSize.value = true
  }
}

// 监听 musicPrompt 变化，自动调整高度
watch(() => props.data.musicPrompt, value => {
  if (typeof value === 'string') musicPrompt.value = value
})
watch(musicPrompt, () => {
  if (musicPrompt.value !== props.data.musicPrompt) canvasStore.updateNodeData(props.id, { musicPrompt: musicPrompt.value })
  nextTick(() => {
    autoResizeTextarea()
  })
})

// 处理提示词框滚轮事件（阻止冒泡，让滚轮作用于文本框滚动条）
function handlePromptWheel(event) {
  handlePromptWheelEvent(event, { getViewport, setViewport, interactionMode })
}

// 配置面板放大：把节点居中到视口中心，方便放大后查看
function centerNodeInViewport() {
  const nodeEl = nodeRef.value
  const paneEl = nodeEl?.closest?.('.vue-flow')
  if (!nodeEl || !paneEl || !getViewport || !setViewport) return

  const nodeRect = nodeEl.getBoundingClientRect()
  const paneRect = paneEl.getBoundingClientRect()
  const viewport = getViewport()
  const targetZoom = EXPANDED_CONFIG_PANEL_NODE_ZOOM
  const nodeCenterFlowX = (nodeRect.left - paneRect.left + nodeRect.width / 2 - viewport.x) / viewport.zoom
  const nodeCenterFlowY = (nodeRect.top - paneRect.top + nodeRect.height / 2 - viewport.y) / viewport.zoom

  setViewport({
    x: paneRect.width / 2 - nodeCenterFlowX * targetZoom,
    y: paneRect.height / 2 - nodeCenterFlowY * targetZoom,
    zoom: targetZoom
  }, { duration: 420 })
}

function toggleConfigPanelExpanded() {
  const nextExpanded = !isConfigPanelExpanded.value
  if (nextExpanded) {
    resetConfigPanelScale()
    centerNodeInViewport()
  }
  isConfigPanelExpanded.value = nextExpanded
  if (nextExpanded) {
    nextTick(() => {
      promptTextareaRef.value?.focus()
    })
  }
}

function collapseConfigPanel() {
  isConfigPanelExpanded.value = false
  resetConfigPanelScale()
}

function handleConfigPanelOutsideMouseDown(event) {
  if (!isConfigPanelExpanded.value) return
  if (configPanelRef.value?.contains(event.target)) return
  collapseConfigPanel()
}

// 组件挂载时添加全局点击事件监听并刷新配置
onMounted(async () => {
  elapsedTimeTimer = setInterval(() => {
    elapsedTimeNow.value = Date.now()
  }, 1000)
  document.addEventListener('click', handleMusicModelDropdownClickOutside)
  document.addEventListener('click', handleSpeedEditorClickOutside)
  document.addEventListener('mousedown', handleConfigPanelOutsideMouseDown)
  window.addEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.addEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.addEventListener('background-task-progress', handleBackgroundTaskProgress)
  nextTick(() => {
    updateNodeInternals(props.id)
    checkAndRestoreAudioEditTasks()
    if (props.data?.taskType === 'audio-generation' && props.data?.taskId && props.data.seedToolTaskId !== props.data.taskId && ['processing', 'queued'].includes(props.data?.status)) {
      pollCozeAudioStatus(props.id, props.data.taskId)
    }
  })
  
  // 刷新品牌配置以获取最新的音乐模型配置
  try {
    await refreshBrandConfig()
    console.log('[AudioNode] 已刷新品牌配置，音乐模型:', musicModels.value)
  } catch (e) {
    console.warn('[AudioNode] 刷新品牌配置失败:', e)
  }
})

// 组件卸载时移除监听
onUnmounted(() => {
  if (elapsedTimeTimer) {
    clearInterval(elapsedTimeTimer)
    elapsedTimeTimer = null
  }
  document.removeEventListener('click', handleMusicModelDropdownClickOutside)
  document.removeEventListener('click', handleSpeedEditorClickOutside)
  document.removeEventListener('mousedown', handleConfigPanelOutsideMouseDown)
  window.removeEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.removeEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.removeEventListener('background-task-progress', handleBackgroundTaskProgress)
})

// 标签编辑状态
const isEditingLabel = ref(false)
const labelInputRef = ref(null)
const localLabel = ref(props.data.label || 'Audio')

// 文件上传引用
const fileInputRef = ref(null)
const audioRef = ref(null)
const promptTextareaRef = ref(null)
const promptHistory = usePromptEditHistory({
  text: musicPrompt, editor: promptTextareaRef, renderKey: promptEditorRenderKey,
  closeMenu: () => { musicMention.value = null }
})

// 播放状态
const isPlaying = ref(false)
const currentTime = ref(0)
const duration = ref(0)
const volume = ref(props.data.volume ?? 1) // 音量 0-1
const showVolumeIndicator = ref(false) // 是否显示音量指示器
let volumeIndicatorTimer = null

// 播放速度
const playbackRate = ref(props.data.playbackRate || 1)
const pendingPlaybackRate = ref(playbackRate.value)
const showSpeedEditor = ref(false)
const downloadAfterSpeedTask = ref(null)
const speedDownloadStarting = ref(false)

watch(() => props.data.playbackRate, (value) => {
  const rate = Number(value) || 1
  playbackRate.value = rate
  pendingPlaybackRate.value = rate
  if (audioRef.value) audioRef.value.playbackRate = rate
})

// 拖拽状态
const isDragOver = ref(false)
const dragCounter = ref(0)

// 节点尺寸 - 与 VideoNode 对齐 420×280
const nodeWidth = ref(props.data.width || 420)
const nodeHeight = ref(props.data.height || 280)
const addRightBtnRef = ref(null)
const addLeftBtnRef = ref(null)

// 是否正在调整尺寸
const isResizing = ref(false)
const resizeHandle = ref(null)
const resizeStart = ref({ x: 0, y: 0, width: 0, height: 0 })
let resizeRafId = null

// 节点样式类
const nodeClass = computed(() => ({
  'canvas-node': true,
  'audio-node': true,
  'selected': props.selected,
  'has-output': hasAudio.value,
  'resizing': isResizing.value
}))

// 是否显示底部配置面板 - 单独选中时显示
const showConfigPanel = computed(() => canShowMediaPrompt(props, canvasStore))

// 横向避开画布工具栏和视口边缘。
const speechOffset = ref(0)
watch([showConfigPanel, speechProvider, isConfigPanelExpanded], async ([open, provider, expanded]) => {
  speechOffset.value = 0
  if (!open || !provider || expanded) return
  await nextTick()
  const panel = configPanelRef.value
  if (!panel) return
  const rect = panel.getBoundingClientRect()
  const shift = Math.max(88 - rect.left, Math.min(0, window.innerWidth - 16 - rect.right))
  speechOffset.value = shift / getViewport().zoom
}, { flush: 'post' })

const inlineConfigPanel = computed(() => {
  return showConfigPanel.value && !showSpeedEditor.value && !isConfigPanelExpanded.value
    ? configPanelRef.value
    : null
})

watch(inlineConfigPanel, (panel, _, onCleanup) => {
  const pane = panel?.closest('.vue-flow')
  if (!pane) return

  const observer = new ResizeObserver(() => {
    const panelRect = panel.getBoundingClientRect()
    if (!panelRect.height) return

    const paneRect = pane.getBoundingClientRect()
    const padding = 24
    const overflow = panelRect.bottom - (paneRect.bottom - padding)
    // 面板比视口高时，优先让面板顶部留在视口内。
    const shift = Math.min(overflow, panelRect.top - (paneRect.top + padding))
    if (shift <= 0) return

    const viewport = getViewport()
    setViewport({ ...viewport, y: viewport.y - shift })
  })
  observer.observe(panel)
  observer.observe(pane)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })

watch(showConfigPanel, (val) => {
  if (!val) {
    musicMention.value = null
    isConfigPanelExpanded.value = false
  }
})

// ========== 音频工具栏相关 ==========
// 是否显示工具栏（单独选中且有音频内容）- 与 ImageNode 保持一致
const showToolbar = computed(() => {
  return props.selected && getSelectedNodes.value.length <= 1 && hasAudio.value
})

const showAudioEditor = ref(false)
const isFullscreenPreview = ref(false)

// 是否有音频
const hasAudio = computed(() => {
  return props.data?.audioUrl || props.data?.output?.url || props.data?.audioData
})

// 是否有数据丢失（旧格式迁移时 blob URL 失效）
const hasDataLost = computed(() => props.data._dataLost === true)
const dataLostReason = computed(() => props.data._lostReason || translateUi('uiMessages.m8010d249bd5b'))

// 是否正在上传中
const isUploading = computed(() => props.data.isUploading === true)

// 是否上传失败
const uploadFailed = computed(() => props.data.uploadFailed === true)

// 是否正在生成中
const isGenerating = computed(() => {
  const status = props.data?.status
  return status === 'processing' || status === 'streaming' || status === 'queued'
})

// 生成状态信息
const generatingStatus = computed(() => {
  const status = props.data?.status
  const progress = props.data?.progress
  
  if (status === 'processing' || status === 'queued') {
    return { get text() { return translateUi('canvas.audioNode.generating') }, icon: '🎵', progress }
  } else if (status === 'streaming') {
    return { get text() { return translateUi('uiMessages.mef7d5dcca185') }, icon: '🎶', progress }
  } else if (status === 'timeout') {
    return { get text() { return translateUi('uiMessages.mb60976e35087') }, icon: '⏰', progress: null }
  } else if (status === 'error') {
    const message = props.data?.error
    const text = String(message).includes('InvalidParameter.ReferenceAudioNoSpeech')
      ? '未检测到清晰人声。生成背景音乐时，请选择「配乐参考」后重新生成。'
      : message || translateUi('canvas.audioNode.generateFailed')
    return { text, icon: '❌', progress: null }
  }
  return null
})

// 获取音频URL
const audioUrl = computed(() => {
  return props.data?.audioUrl || props.data?.output?.url || props.data?.audioData || ''
})

// 音频标题
const audioTitle = computed(() => {
  return props.data?.title || props.data?.fileName || translateUi('canvas.nodeConfig.audioInput.label')
})

function openAudioEditor(event) {
  event?.stopPropagation()
  if (isUploading.value) {
    showAlert(translateUi('uiMessages.m8448bc4a2395'), translateUi('common.info'))
    return
  }
  if (!audioUrl.value) {
    showAlert(translateUi('uiMessages.m643c77b8a9ea'), translateUi('common.info'))
    return
  }
  showAudioEditor.value = true
}

function createAudioEditProcessingNode(taskId, editOptions) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null

  const newNodeId = `audio_edit_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
  const label = editOptions.mode === 'trim' ? translateUi('uiMessages.m0d1ae83d1b67') : translateUi('uiMessages.m255ac986c171')

  canvasStore.addNode({
    id: newNodeId,
    type: 'audio',
    position: {
      x: currentNode.position.x + 500,
      y: currentNode.position.y
    },
    data: {
      label,
      title: label,
      status: 'processing',
      processingStartedAt: Date.now(),
      progress: editOptions.mode === 'trim' ? translateUi('uiMessages.m7b082a4d2326') : translateUi('uiMessages.m638aa63d147e'),
      taskId,
      taskType: 'audio-edit',
      sourceNodeId: props.id,
      sourceAudioUrl: audioUrl.value,
      editOptions
    }
  })

  canvasStore.addEdge({
    id: `edge-${props.id}-${newNodeId}-${Date.now()}`,
    source: props.id,
    target: newNodeId,
    sourceHandle: 'output',
    targetHandle: 'input',
    type: 'default'
  })

  return newNodeId
}

async function handleAudioEditorSubmit(editOptions) {
  showAudioEditor.value = false

  try {
    const result = await submitAudioEdit({
      audioUrl: audioUrl.value,
      sourceNodeId: props.id,
      ...editOptions
    })
    const taskId = result.taskId || result.task_id
    if (!taskId) throw new Error(translateUi('uiMessages.m57bdbe7ddeeb'))

    const resultNodeId = createAudioEditProcessingNode(taskId, editOptions)
    const currentTab = canvasStore.getCurrentTab()
    registerTask({
      taskId,
      type: 'audio-edit',
      nodeId: resultNodeId,
      tabId: currentTab?.id,
      metadata: {
        sourceNodeId: props.id,
        sourceUrl: audioUrl.value,
        editOptions
      }
    })
  } catch (error) {
    console.error('[AudioNode] 音频编辑提交失败:', error)
    if (isPromptSafetyBlockedError(error)) {
      const dialog = buildPromptSafetyDialog(error)
      await showAlert(dialog.message, dialog.title, dialog.detail)
      return
    }
    await showAlert(formatAudioErrorMessage(error.message || translateUi('uiMessages.mc1f5c2418b17')), translateUi('common.error'))
  }
}

function handleBackgroundTaskComplete(event) {
  const { taskId, task } = event.detail
  if (task.nodeId !== props.id || task.type !== 'audio-edit') return

  const outputUrl = task.result?.audio_url || task.result?.outputUrl || task.result?.url
  if (outputUrl) {
    const isSpeedEdit = task.metadata?.operation === 'speed'
    const outputDuration = Number(task.result?.duration)
    if (isSpeedEdit) {
      playbackRate.value = 1
      pendingPlaybackRate.value = 1
      if (audioRef.value) audioRef.value.playbackRate = 1
    }
    canvasStore.updateNodeData(props.id, {
      status: 'success',
      progress: null,
      audioUrl: outputUrl,
      audioData: outputUrl,
      ...(isSpeedEdit ? { playbackRate: 1 } : {}),
      output: {
        type: 'audio',
        url: outputUrl,
        ...(Number.isFinite(outputDuration) && outputDuration > 0 ? { duration: outputDuration } : {}),
        sourceUrl: task.metadata?.sourceUrl
      }
    })
    if (isSpeedEdit && downloadAfterSpeedTask.value === taskId) {
      downloadAfterSpeedTask.value = null
      downloadAudioFile(outputUrl)
    }
  } else {
    if (downloadAfterSpeedTask.value === taskId) downloadAfterSpeedTask.value = null
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      progress: null,
      error: translateUi('uiMessages.mb3ff9243a4f4')
    })
  }
  removeCompletedTask(taskId)
}

function handleBackgroundTaskFailed(event) {
  const { taskId, task } = event.detail
  if (task.nodeId !== props.id || task.type !== 'audio-edit') return

  if (downloadAfterSpeedTask.value === taskId) downloadAfterSpeedTask.value = null
  if (task.metadata?.operation === 'speed') {
    playbackRate.value = 1
    pendingPlaybackRate.value = 1
  }
  canvasStore.updateNodeData(props.id, {
    status: 'error',
    progress: null,
    ...(task.metadata?.operation === 'speed' ? { playbackRate: 1 } : {}),
    error: formatAudioErrorMessage(task.error || translateUi('uiMessages.ma035554b9e3a'))
  })
  if (task.metadata?.operation === 'speed' && audioRef.value) {
    audioRef.value.playbackRate = 1
  }
  removeCompletedTask(taskId)
}

function handleBackgroundTaskProgress(event) {
  const { task } = event.detail
  if (task.nodeId !== props.id || task.type !== 'audio-edit') return

  canvasStore.updateNodeData(props.id, {
    status: 'processing',
    processingStartedAt: Date.now(),
    progress: task.result?.progress || task.progress || translateUi('uiMessages.m638aa63d147e')
  })
}

function checkAndRestoreAudioEditTasks() {
  const nodeTasks = getTasksByNodeId(props.id)
  for (const task of nodeTasks) {
    if (task.type !== 'audio-edit') continue
    if (task.status === 'completed') {
      handleBackgroundTaskComplete({ detail: { taskId: task.taskId, task } })
    } else if (task.status === 'failed') {
      handleBackgroundTaskFailed({ detail: { taskId: task.taskId, task } })
    } else if (task.status === 'processing' || task.status === 'pending') {
      canvasStore.updateNodeData(props.id, {
        status: 'processing',
        progress: task.progress || translateUi('uiMessages.m638aa63d147e')
      })
    }
  }
}

// 节点内容样式
const contentStyle = computed(() => {
  if (hasAudio.value) {
    return { width: `${nodeWidth.value}px` }
  }
  return {
    width: `${nodeWidth.value}px`,
    minHeight: `${nodeHeight.value}px`
  }
})

// 格式化时间
function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '00:00'
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

// 播放进度百分比
const progressPercent = computed(() => {
  if (!duration.value) return 0
  return (currentTime.value / duration.value) * 100
})

// 按当前播放倍率显示用户实际感知的播放时间。
const effectiveCurrentTime = computed(() => {
  const rate = Number(playbackRate.value)
  return rate > 0 ? currentTime.value / rate : currentTime.value
})
const effectiveDuration = computed(() => {
  const rate = Number(playbackRate.value)
  return rate > 0 ? duration.value / rate : duration.value
})

// 同步 label 变化
watch(() => props.data.label, (newLabel) => {
  if (newLabel !== undefined && newLabel !== localLabel.value) {
    localLabel.value = newLabel
  }
})

// 双击标签进入编辑模式
function handleLabelDoubleClick(event) {
  event.stopPropagation()
  isEditingLabel.value = true
  nextTick(() => {
    if (labelInputRef.value) {
      labelInputRef.value.focus()
      labelInputRef.value.select()
    }
  })
}

// 保存标签
function saveLabelEdit() {
  isEditingLabel.value = false
  const newLabel = localLabel.value.trim() || 'Audio'
  localLabel.value = newLabel
  canvasStore.updateNodeData(props.id, { label: newLabel })
}

// 标签输入框键盘事件
function handleLabelKeyDown(event) {
  if (event.key === 'Enter') {
    event.preventDefault()
    saveLabelEdit()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    isEditingLabel.value = false
    localLabel.value = props.data.label || 'Audio'
  }
}

// 触发上传
function triggerUpload() {
  fileInputRef.value?.click()
}

const quickActions = [
  {
    icon: Upload,
    get label() { return translateUi('canvas.audioNode.upload') },
    action: () => triggerUpload()
  }
]

// 处理文件上传 - 使用 blob URL 秒加载 + 后台异步上传到云存储
async function handleFileUpload(event) {
  const files = event.target.files
  if (!files || files.length === 0) return
  
  const file = files[0]
  if (!file.type.startsWith('audio/')) {
    alert(translateUi('uiMessages.md11f17c07161'))
    return
  }
  
  try {
    // 🚀 使用 blob URL 实现秒加载预览
    const blobUrl = URL.createObjectURL(file)
    console.log('[AudioNode] 秒加载 - 使用 blob URL 预览:', blobUrl)
    
    // 立即更新节点显示（使用 blob URL）
    // 🔧 同时清除上传失败/数据丢失状态
    canvasStore.updateNodeData(props.id, {
      audioUrl: blobUrl,
      fileName: file.name,
      title: file.name,
      status: 'success',
      output: {
        type: 'audio',
        url: blobUrl
      },
      isUploading: true, // 标记正在上传
      // 清除错误状态
      uploadFailed: false,
      uploadError: null,
      _dataLost: false,
      _lostReason: null
    })
    
    // 🔄 后台异步上传到云存储
    uploadAudioFileAsync(file, blobUrl, props.id)
    
  } catch (error) {
    console.error('[AudioNode] 上传失败:', error)
    await showAlert(translateUi('uiMessages.m05e29f2ccb16'), translateUi('common.error'))
  }
  
  // 清空文件选择
  event.target.value = ''
}

// 后台异步上传音频文件到云存储
async function uploadAudioFileAsync(file, blobUrl, nodeId) {
  const tabId = canvasStore.activeTabId
  try {
    console.log('[AudioNode] 后台异步上传音频开始:', file.name, '大小:', Math.round(file.size / 1024), 'KB')
    
    const result = await uploadCanvasMedia(file, 'audio', { nodeId, tabId })
    console.log('[AudioNode] 音频上传成功，云URL:', result.url)
    canvasStore.commitMediaUpload({ nodeId, blobUrl, mediaType: 'audio', uploaded: result, tabId })
    
  } catch (error) {
    // 主动取消（离开画布）也必须复位 isUploading，否则节点永久卡"上传中"；取消场景不注册自动重试
    if (error?.name === 'AbortError') {
      canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
      return
    }
    console.error('[AudioNode] 音频上传失败:', error.message)
    canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
    uploadManager.registerFailedUpload(`aud_${nodeId}_${Date.now()}`, {
      nodeId, tabId, file, type: 'audio', blobUrl,
      field: 'audioUrl',
      error: error.message
    })
  }
}

// 切换播放/暂停
function togglePlay() {
  if (!audioRef.value) return
  
  if (isPlaying.value) {
    audioRef.value.pause()
  } else {
    audioRef.value.play()
  }
}

// 音频事件处理
function handleTimeUpdate() {
  if (audioRef.value) {
    currentTime.value = audioRef.value.currentTime
  }
}

function handleLoadedMetadata() {
  if (audioRef.value) {
    const audioDuration = Number(audioRef.value.duration)
    if (Number.isFinite(audioDuration) && audioDuration > 0) {
      duration.value = audioDuration
      canvasStore.updateNodeData(props.id, {
        audioDuration,
        ...(props.data.output
          ? { output: { ...props.data.output, duration: audioDuration } }
          : {})
      })
    }
    // 应用保存的播放速度
    audioRef.value.playbackRate = playbackRate.value
  }
}

function handlePlay() {
  isPlaying.value = true
}

function handlePause() {
  isPlaying.value = false
}

function handleEnded() {
  isPlaying.value = false
  currentTime.value = 0
}

// 鼠标悬停自动播放
function handleMouseEnter() {
  if (!audioRef.value || !hasAudio.value) return
  audioRef.value.volume = volume.value
  audioRef.value.play().catch(() => {
    // 忽略自动播放被阻止的错误
  })
}

// 鼠标离开暂停播放
function handleMouseLeave() {
  if (!audioRef.value) return
  audioRef.value.pause()
}

// 滚轮调整音量
function handleWheel(event) {
  if (!audioRef.value || !hasAudio.value) return
  
  event.preventDefault()
  event.stopPropagation()
  
  // 向上滚动增加音量，向下滚动减少音量
  const delta = event.deltaY < 0 ? 0.1 : -0.1
  const newVolume = Math.max(0, Math.min(1, volume.value + delta))
  
  volume.value = newVolume
  audioRef.value.volume = newVolume
  
  // 保存音量到节点数据
  canvasStore.updateNodeData(props.id, { volume: newVolume })
  
  // 显示音量指示器
  showVolumeIndicator.value = true
  if (volumeIndicatorTimer) {
    clearTimeout(volumeIndicatorTimer)
  }
  volumeIndicatorTimer = setTimeout(() => {
    showVolumeIndicator.value = false
  }, 1500)
}

// 点击进度条跳转
function handleProgressClick(event) {
  if (!audioRef.value || !duration.value) return
  
  const rect = event.currentTarget.getBoundingClientRect()
  const percent = (event.clientX - rect.left) / rect.width
  audioRef.value.currentTime = percent * duration.value
}

// 拖拽上传
function handleDragEnter(e) {
  e.preventDefault()
  e.stopPropagation()
  dragCounter.value++
  isDragOver.value = true
}

function handleDragLeave(e) {
  e.preventDefault()
  e.stopPropagation()
  dragCounter.value--
  if (dragCounter.value === 0) {
    isDragOver.value = false
  }
}

function handleDragOver(e) {
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
}

async function handleDrop(e) {
  e.preventDefault()
  e.stopPropagation()
  isDragOver.value = false
  dragCounter.value = 0
  
  const files = e.dataTransfer?.files
  if (!files || files.length === 0) return
  
  const file = files[0]
  if (!file.type.startsWith('audio/')) return
  
  try {
    // 🔧 改进：使用 blob URL 立即显示 + 后台上传到云端（不再存储 base64）
    const blobUrl = URL.createObjectURL(file)
    
    canvasStore.updateNodeData(props.id, {
      audioUrl: blobUrl,
      fileName: file.name,
      title: file.name,
      status: 'success',
      output: {
        type: 'audio',
        url: blobUrl
      },
      isUploading: true
    })
    
    // 🔧 后台异步上传到云端
    uploadAudioFileAsync(file, blobUrl, props.id)
  } catch (error) {
    console.error('[AudioNode] 拖拽上传失败:', error)
  }
}

// 右键菜单
function handleContextMenu(event) {
  event.preventDefault()
  canvasStore.openContextMenu(
    { x: event.clientX, y: event.clientY },
    { id: props.id, type: 'audio-input', position: { x: 0, y: 0 }, data: props.data }
  )
}

// 左侧添加按钮
// 左侧添加按钮 - 按下后拖动：反向拖出连线（松开在空白处推荐上游节点，落在其他节点上连接其输出）
function handleAddLeftMouseDown(event) {
  watchLeftAddButtonDrag(event, { onDragStart: startLeftDragConnection })
}

function startLeftDragConnection() {
  const buttonPosition = getElementCenterFlowPosition(addLeftBtnRef.value, getViewport())
  if (!buttonPosition) return
  canvasStore.startDragConnection(props.id, 'input', buttonPosition, null, 'reverse')
}

function handleAddLeftClick(event) {
  event.stopPropagation()
  canvasStore.openNodeSelector(
    { x: event.clientX, y: event.clientY },
    'node-left',
    props.id
  )
}

// ========== 右侧添加按钮交互（单击/长按） ==========
const LONG_PRESS_DURATION = 300
let pressTimer = null
let isLongPress = false
let pressStartPos = { x: 0, y: 0 }

function handleAddRightMouseDown(event) {
  event.stopPropagation()
  event.preventDefault()
  
  isLongPress = false
  pressStartPos = { x: event.clientX, y: event.clientY }
  
  pressTimer = setTimeout(() => {
    isLongPress = true
    startDragConnection(event)
  }, LONG_PRESS_DURATION)
  
  document.addEventListener('mousemove', handleAddRightMouseMove)
  document.addEventListener('mouseup', handleAddRightMouseUp)
}

function handleAddRightMouseMove(event) {
  const dx = event.clientX - pressStartPos.x
  const dy = event.clientY - pressStartPos.y
  const distance = Math.sqrt(dx * dx + dy * dy)
  
  if (distance > 5 && !isLongPress) {
    clearTimeout(pressTimer)
    isLongPress = true
    startDragConnection(event)
  }
}

function handleAddRightMouseUp(event) {
  clearTimeout(pressTimer)
  document.removeEventListener('mousemove', handleAddRightMouseMove)
  document.removeEventListener('mouseup', handleAddRightMouseUp)
  
  if (!isLongPress) {
    canvasStore.openNodeSelector(
      { x: event.clientX, y: event.clientY },
      'node',
      props.id
    )
  }
}

function startDragConnection(event) {
  const buttonPosition = getElementCenterFlowPosition(addRightBtnRef.value, getViewport())
  if (buttonPosition) {
    canvasStore.startDragConnection(props.id, 'output', buttonPosition)
    return
  }

  console.warn('[AudioNode] 无法获取右侧 + 按钮中心，取消拖拽连线', { nodeId: props.id })
}

// 开始调整尺寸
function handleResizeStart(handle, event) {
  event.stopPropagation()
  event.preventDefault()
  
  isResizing.value = true
  resizeHandle.value = handle
  resizeStart.value = {
    x: event.clientX,
    y: event.clientY,
    width: nodeWidth.value,
    height: nodeHeight.value
  }
  
  document.addEventListener('mousemove', handleResizeMove)
  document.addEventListener('mouseup', handleResizeEnd)
}

function handleResizeMove(event) {
  if (!isResizing.value) return
  
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId)
  }
  
  const clientX = event.clientX
  const clientY = event.clientY
  
  resizeRafId = requestAnimationFrame(() => {
    if (!isResizing.value) return
    
    const deltaX = clientX - resizeStart.value.x
    const deltaY = clientY - resizeStart.value.y
    
    const viewport = canvasStore.viewport
    const zoom = viewport.zoom || 1
    
    if (resizeHandle.value === 'right' || resizeHandle.value === 'corner') {
      nodeWidth.value = Math.max(320, resizeStart.value.width + deltaX / zoom)
    }
    
    if (resizeHandle.value === 'bottom' || resizeHandle.value === 'corner') {
      nodeHeight.value = Math.max(200, resizeStart.value.height + deltaY / zoom)
    }
    
    // 实时更新连线位置
    updateNodeInternals(props.id)
    
    resizeRafId = null
  })
}

function handleResizeEnd() {
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId)
    resizeRafId = null
  }
  
  isResizing.value = false
  resizeHandle.value = null
  
  canvasStore.updateNodeData(props.id, {
    width: nodeWidth.value,
    height: nodeHeight.value
  })
  
  // 更新节点内部状态，确保连线位置跟随 Handle 位置变化
  nextTick(() => {
    updateNodeInternals(props.id)
  })
  
  document.removeEventListener('mousemove', handleResizeMove)
  document.removeEventListener('mouseup', handleResizeEnd)
}

// ========== 工具栏处理函数 ==========

// 走 startStreamDownload：浏览器原生下载栏（带进度），点击立即响应
async function handleToolbarDownload() {
  if (speedDownloadStarting.value || downloadAfterSpeedTask.value) return

  const speedTask = getTasksByNodeId(props.id).find(task =>
    task.type === 'audio-edit' && task.metadata?.operation === 'speed' &&
    (task.status === 'pending' || task.status === 'processing')
  )
  if (speedTask) {
    downloadAfterSpeedTask.value = speedTask.taskId
    return
  }
  if (props.data?.status === 'processing' && props.data?.taskType === 'audio-edit') {
    await showAlert(translateUi('uiMessages.mf1252f2e96b8'), translateUi('common.info'))
    return
  }
  if (normalizePlaybackRate(playbackRate.value, 1) !== 1) {
    speedDownloadStarting.value = true
    try {
      await applyPlaybackRate(true)
    } finally {
      speedDownloadStarting.value = false
    }
    return
  }

  await downloadAudioFile(audioUrl.value)
}

async function downloadAudioFile(url) {
  if (!url) return
  
  const extension = /\.(mp3|wav|ogg|m4a)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() ||
    /\.(mp3|wav|ogg|m4a)$/i.exec(props.data?.fileName || '')?.[1]?.toLowerCase() || 'mp3'
  const filename = getCanvasNodeDownloadName({ type: 'audio', data: props.data }, extension)
  
  try {
    if (url.startsWith('data:')) {
      // Base64 数据 - 直接在本地处理
      const parts = url.split(',')
      const mimeMatch = parts[0].match(/:(.*?);/)
      const mime = mimeMatch ? mimeMatch[1] : 'audio/mpeg'
      const binary = atob(parts[1])
      const array = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        array[i] = binary.charCodeAt(i)
      }
      const blob = new Blob([array], { type: mime })
      const downloadUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = downloadUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(downloadUrl)
      return
    }

    const { startStreamDownload } = await import('@/api/client')
    startStreamDownload(url, filename)
    console.log('[AudioNode] 已开始下载音频:', filename)
  } catch (error) {
    console.error('[AudioNode] 下载失败:', error)
  }
}

function openFullscreenPreview() {
  if (audioUrl.value) {
    isFullscreenPreview.value = true
  }
}

function closeFullscreenPreview() {
  isFullscreenPreview.value = false
}

function handleToolbarPreview() {
  openFullscreenPreview()
}

// 打开变速面板：滑块/数值输入会即时应用播放速度。
function toggleSpeedEditor(event) {
  event.stopPropagation()
  pendingPlaybackRate.value = playbackRate.value
  showSpeedEditor.value = !showSpeedEditor.value
}

function normalizePlaybackRate(value, fallback = null) {
  if (value === '' || value === null || value === undefined) return fallback
  const numericValue = Number(value)
  if (!Number.isFinite(numericValue)) return fallback
  return Math.max(0.5, Math.min(2, numericValue))
}

function updatePlaybackRate(value) {
  const rate = normalizePlaybackRate(value)
  if (rate === null) return

  playbackRate.value = rate
  pendingPlaybackRate.value = rate

  // 更新音频元素的播放速度
  if (audioRef.value) {
    audioRef.value.playbackRate = rate
  }

  // 保存到节点数据
  canvasStore.updateNodeData(props.id, { playbackRate: rate })
}

function handlePlaybackRateInput(event) {
  updatePlaybackRate(event?.target?.value)
}

async function applyPlaybackRate(downloadOnComplete = false) {
  const rate = normalizePlaybackRate(pendingPlaybackRate.value, 1)
  updatePlaybackRate(rate)
  showSpeedEditor.value = false

  if (rate === 1) return
  const sourceUrl = audioUrl.value
  const sourceDuration = Number(duration.value || props.data?.audioDuration)
  if (!sourceUrl || sourceUrl.startsWith('blob:')) {
    updatePlaybackRate(1)
    await showAlert(translateUi('uiMessages.m20b6a33bc542'), translateUi('common.info'))
    return
  }
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    updatePlaybackRate(1)
    await showAlert(translateUi('uiMessages.m02b32cd3f9a8'), translateUi('common.info'))
    return
  }

  try {
    const result = await submitAudioEdit({
      audioUrl: sourceUrl,
      startTime: 0,
      endTime: sourceDuration,
      speed: rate,
      format: 'mp3'
    })
    const taskId = result.taskId || result.task_id
    if (!taskId) throw new Error(translateUi('uiMessages.m3c5097f7bdce'))
    if (downloadOnComplete) downloadAfterSpeedTask.value = taskId
    canvasStore.updateNodeData(props.id, {
      status: 'processing',
      progress: translateUi('uiMessages.mba4b93a0eade'),
      taskId,
      taskType: 'audio-edit'
    })
    registerTask({
      taskId,
      type: 'audio-edit',
      nodeId: props.id,
      tabId: canvasStore.getCurrentTab()?.id,
      metadata: {
        operation: 'speed',
        sourceNodeId: props.id,
        sourceUrl,
        playbackRate: rate
      }
    })
  } catch (error) {
    console.error('[AudioNode] 音频变速提交失败:', error)
    downloadAfterSpeedTask.value = null
    updatePlaybackRate(1)
    await showAlert(formatAudioErrorMessage(error.message || translateUi('uiMessages.me735bb8a122e')), translateUi('common.error'))
  }
}

useGroupExecutor(props.id, handleGenerateMusic)

function handleSpeedEditorClickOutside(event) {
  if (!event.target.closest('.speed-editor') && !event.target.closest('.speed-toolbar-btn')) {
    showSpeedEditor.value = false
  }
}

</script>

<template>
  <div 
    ref="nodeRef"
    :class="nodeClass" 
    @contextmenu="handleContextMenu"
    @dragenter="handleDragEnter"
    @dragleave="handleDragLeave"
    @dragover="handleDragOver"
    @drop="handleDrop"
  >
    <BreakdownReferenceDetails v-if="data.breakdown" :reference="data.breakdown" />
    <!-- 音频工具栏（选中且有音频时显示）- 与 ImageNode 保持一致 -->
    <AddToAgentButton standalone v-if="showConfigPanel && !showToolbar" :node-id="id" type="audio" :text="musicPrompt" />
    <div v-show="showToolbar && !props.data?.readonly" class="audio-toolbar">
      <AddToAgentButton v-if="showToolbar" :node-id="id" type="audio" :url="audioUrl" />
      <SeedanceReviewButton :node-id="id" :data="data" asset-type="Audio">
        <template #icon><ShieldCheck aria-hidden="true" /></template>
      </SeedanceReviewButton>
      <SeedMediaTool v-if="showToolbar && !data.readonly" kind="audio" :node-id="id" :url="audioUrl" v-slot="{ open, disabled, title: toolTitle }">
        <button type="button" class="toolbar-btn nodrag nopan" :title="toolTitle" :disabled="disabled" aria-haspopup="dialog"
          @pointerdown.stop @mousedown.stop.prevent @click.stop="open">
          <AudioLines :size="16" aria-hidden="true" /><span>音频分轨</span>
        </button>
      </SeedMediaTool>
      <button class="toolbar-btn" :title="translateUi('uiMessages.mb32222d6ea20')" @mousedown.stop.prevent="openAudioEditor" @click.stop.prevent>
        <Scissors aria-hidden="true" />
        <span>{{ translateUi('uiMessages.m043a57f12fb2') }}</span>
      </button>

      <div class="toolbar-divider"></div>

      <button class="toolbar-btn speed-toolbar-btn" :title="translateUi('uiMessages.m1eede67ef0f6')" @mousedown.stop.prevent="toggleSpeedEditor" @click.stop.prevent>
        <Gauge aria-hidden="true" />
        <span>{{ translateUi('uiMessages.m1eede67ef0f6') }}</span>
      </button>

      <div class="toolbar-divider"></div>
      
      <!-- 下载按钮 -->
      <button class="toolbar-btn icon-only" :title="downloadAfterSpeedTask || speedDownloadStarting ? translateUi('uiMessages.m93c6003e5daf') : translateUi('canvas.assetPanel.directory.download')" :disabled="!!downloadAfterSpeedTask || speedDownloadStarting" @mousedown.stop.prevent="handleToolbarDownload" @click.stop.prevent>
        <Download aria-hidden="true" />
      </button>
      <button class="toolbar-btn icon-only" :title="translateUi('canvas.contextMenu.fullscreenPreview')" @mousedown.stop.prevent="handleToolbarPreview" @click.stop.prevent>
        <Maximize aria-hidden="true" />
      </button>
    </div>

    <div v-if="showToolbar && showSpeedEditor && !props.data?.readonly" class="speed-editor nodrag" @mousedown.stop @pointerdown.stop @click.stop>
      <button class="speed-editor-cancel" @click="showSpeedEditor = false">{{ translateUi('uiMessages.m6ebd0a3bb2f9') }}</button>
      <span class="speed-boundary">0.5x</span>
      <input v-model.number="pendingPlaybackRate" class="speed-slider" type="range" min="0.5" max="2" step="0.05" :aria-label="translateUi('uiMessages.mc114a632b201')" @input="handlePlaybackRateInput" />
      <span class="speed-boundary">2.0x</span>
      <input v-model.number="pendingPlaybackRate" class="speed-number" type="number" min="0.5" max="2" step="0.05" :aria-label="translateUi('uiMessages.m25eb0554b839')" @input="handlePlaybackRateInput" />
      <button class="speed-editor-apply" :title="translateUi('uiMessages.m753da98c781e')" @click="applyPlaybackRate()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 20V4m0 0L5 11m7-7l7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    
    <!-- 节点标签 -->
    <NodeLabelRow kind="audio" :width="contentStyle.width">
      <div
        v-if="!isEditingLabel"
        class="node-label"
        @dblclick="handleLabelDoubleClick"
        :title="'双击重命名'"
      >
        {{ localLabel }}
      </div>
      <input
        v-else
        ref="labelInputRef"
        v-model="localLabel"
        type="text"
        class="node-label-input"
        @blur="saveLabelEdit"
        @keydown="handleLabelKeyDown"
        @click.stop
        @mousedown.stop
      />
    </NodeLabelRow>
    
    <!-- 节点主体 -->
    <div class="node-wrapper">
      <NodeResultHistory v-if="!props.data.readonly" :id="props.id" :data="props.data" kind="audio" />
      <!-- 左侧输入端口（与左侧加号共用定位坐标系） -->
      <Handle
        type="target"
        :position="Position.Left"
        id="input"
        class="node-handle node-handle-hidden"
        :style="{ position: 'absolute', left: '-34.5px', top: '50%', transform: 'translateY(-50%)' }"
      />

      <!-- 左侧添加按钮 -->
      <button 
        ref="addLeftBtnRef"
        class="node-add-btn node-add-btn-left nodrag"
        @mousedown.stop="handleAddLeftMouseDown"
        :title="translateUi('uiMessages.m326a1923db7e')"
        @click="handleAddLeftClick"
      >
        +
      </button>
      
      <!-- 节点卡片 -->
      <div 
        class="node-card" 
        :class="{
          'drag-over': isDragOver,
          'is-processing': props.data?.status === 'processing'
        }"
        :style="contentStyle"
      >
        <!-- 彗星环绕发光特效（与视频/图像节点的处理中状态一致） -->
        <svg
          v-if="props.data?.status === 'processing' && canvasStore.performanceMode === 'full'"
          class="comet-border"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient :id="'comet-gradient-audio-' + id" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="transparent" />
              <stop offset="70%" stop-color="rgba(74, 222, 128, 0.3)" />
              <stop offset="90%" stop-color="rgba(74, 222, 128, 0.8)" />
              <stop offset="100%" stop-color="#4ade80" />
            </linearGradient>
            <filter :id="'comet-glow-audio-' + id" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <rect x="1" y="1" width="98" height="98" rx="8" fill="none" stroke="rgba(74, 222, 128, 0.15)" stroke-width="1" />
          <rect
            class="comet-path"
            x="1"
            y="1"
            width="98"
            height="98"
            rx="8"
            fill="none"
            :stroke="'url(#comet-gradient-audio-' + id + ')'"
            stroke-width="2"
            :filter="'url(#comet-glow-audio-' + id + ')'"
          />
        </svg>

        <!-- 隐藏的文件上传 -->
        <input 
          ref="fileInputRef"
          type="file" 
          accept="audio/*"
          class="hidden-file-input"
          @change="handleFileUpload"
        />
        
        <!-- 生成中状态（与视频/图像节点统一） -->
        <div v-if="props.data?.status === 'processing'" class="node-content preview-loading">
          <div class="loading-spinner"></div>
          <span class="loading-title">{{ translateUi('uiMessages.m85c8e755a5bf') }}</span>
          <span class="processing-duration-text">{{ audioProcessingElapsedText(props.data) }}</span>
          <span class="loading-hint">{{ translateUi('uiMessages.meb2dead15d17') }}</span>
        </div>

        <!-- 有音频时显示播放器 -->
        <div
          v-else-if="hasAudio"
          class="audio-output-wrapper"
          @mouseenter="handleMouseEnter"
          @mouseleave="handleMouseLeave"
          @wheel.prevent="handleWheel"
        >
          <!-- 隐藏的 audio 元素 -->
          <audio
            ref="audioRef"
            :src="audioUrl"
            @timeupdate="handleTimeUpdate"
            @loadedmetadata="handleLoadedMetadata"
            @play="handlePlay"
            @pause="handlePause"
            @ended="handleEnded"
          />

          <!-- 音量指示器 -->
          <div v-if="showVolumeIndicator" class="volume-indicator">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path v-if="volume > 0.5" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
              <path v-else-if="volume > 0" d="M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>
              <path v-else d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
            </svg>
            <span class="volume-value">{{ Math.round(volume * 100) }}%</span>
          </div>

          <!-- 音频可视化区域 -->
          <div class="audio-visual" :title="translateUi('uiMessages.m8e1d4188d82a')" @click="handleProgressClick">
            <div class="audio-wave">
              <template v-if="data.breakdown?.waveform?.length"><span v-for="(peak, i) in data.breakdown.waveform" :key="i" :style="{ height: Math.max(3, peak * 86) + 'px' }"></span></template>
              <template v-else><span v-for="i in 43" :key="i" :class="{ active: isPlaying }"></span></template>
            </div>
            <div class="audio-playhead" :style="{ left: progressPercent + '%' }"></div>
          </div>

          <!-- 播放控制 -->
          <div class="audio-controls">
            <!-- 时间显示 -->
            <div class="time-display">
              {{ formatTime(effectiveCurrentTime) }} / {{ formatTime(effectiveDuration) }}
            </div>

            <button class="play-btn" @click="togglePlay">
              <svg v-if="isPlaying" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4" height="16" rx="1"/>
                <rect x="14" y="4" width="4" height="16" rx="1"/>
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z"/>
              </svg>
            </button>
            <span class="audio-controls-spacer" aria-hidden="true"></span>
          </div>

          <button
            v-if="props.data?.canSaveDesignedVoice && !props.data?.designedVoiceSaved"
            type="button"
            class="save-designed-voice-btn"
            :disabled="isSavingDesignedVoice"
            @click.stop="saveDesignedVoice"
          >
            {{ isSavingDesignedVoice ? translateUi('uiMessages.mff509c9ba052') : translateUi('uiMessages.mcc7df7dd40af') }}
          </button>
          <p v-else-if="props.data?.canSaveDesignedVoice" class="designed-voice-saved">{{ translateUi('uiMessages.m684451335278') }}</p>

        </div>
        
        <!-- 生成中状态 -->
        <div v-else-if="isGenerating || generatingStatus" class="node-content generating-state">
          <div class="generating-indicator">
            <div class="generating-icon" :class="{ spinning: isGenerating }">
              {{ generatingStatus?.icon || '🎵' }}
            </div>
            <div class="generating-text">{{ generatingStatus?.text || translateUi('tips.processing') }}</div>
            <div v-if="generatingStatus?.progress" class="generating-progress">
              {{ generatingStatus.progress }}
            </div>
            <!-- 流式预览：显示可播放的预览 -->
            <div v-if="props.data?.status === 'streaming' && props.data?.audioUrl" class="streaming-preview">
              <audio :src="props.data.audioUrl" controls class="streaming-audio"></audio>
            </div>
          </div>
        </div>
        
        <!-- 数据丢失状态（旧格式 blob URL 失效） -->
        <div v-else-if="hasDataLost" class="node-content">
          <div class="error-state data-lost">
            <div class="error-icon">⚠️</div>
            <div class="error-text">{{ dataLostReason }}</div>
            <button class="retry-btn" @click="triggerUpload">{{ translateUi('uiMessages.m11b7c7173da2') }}</button>
          </div>
        </div>
        
        <!-- 上传中状态 -->
        <div v-else-if="isUploading" class="node-content">
          <div class="upload-progress">
            <span class="processing-text">{{ translateUi('tips.uploading') }}</span>
          </div>
        </div>
        
        <!-- 上传失败状态 -->
        <div v-else-if="uploadFailed" class="node-content">
          <div class="error-state upload-failed">
            <div class="error-icon">⚠️</div>
            <div class="error-text">{{ translateUi('uiMessages.m34baf7a48a63') }}</div>
            <button class="retry-btn" @click="triggerUpload">{{ translateUi('uiMessages.m11b7c7173da2') }}</button>
          </div>
        </div>
        
        <!-- 无音频时显示空状态 -->
        <div v-else class="node-content">
          <div class="empty-state node-quick-start">
            <div class="quick-start-heading">{{ translateUi('canvas.textNode.try') }}</div>
            <button
              v-for="action in quickActions"
              type="button"
              :key="action.label"
              class="quick-action nodrag nopan"
              @pointerdown.stop
              @touchstart.stop
              @touchmove.stop
              @keydown.stop
              @dblclick.stop
              @click.stop="action.action"
            >
              <span class="quick-start-icon"><component :is="action.icon" aria-hidden="true" /></span>
              <span class="quick-start-label">{{ action.label }}</span>
              <ChevronRight class="quick-start-arrow" aria-hidden="true" />
            </button>
            <p class="quick-start-note">{{ translateUi('uiMessages.m8b9be18c0738') }}</p>
          </div>
        </div>
        
        <!-- 拖拽覆盖层 -->
        <div v-if="isDragOver" class="drag-overlay">
          <div class="drag-hint">{{ translateUi('uiMessages.m49f5afdbd93a') }}</div>
        </div>
        
        <!-- Resize Handles -->
        <div 
          class="resize-handle resize-handle-right"
          @mousedown="handleResizeStart('right', $event)"
        ></div>
        <div 
          class="resize-handle resize-handle-bottom"
          @mousedown="handleResizeStart('bottom', $event)"
        ></div>
        <div 
          class="resize-handle resize-handle-corner"
          @mousedown="handleResizeStart('corner', $event)"
        ></div>
      </div>
      
      <!-- 输出端口 (隐藏但保留给 Vue Flow 用于边渲染) -->
      <Handle
        type="source"
        :position="Position.Right"
        id="output"
        class="node-handle node-handle-hidden"
        :style="{ position: 'absolute', right: '-34.5px', top: '50%', transform: 'translateY(-50%)' }"
      />

      <!-- 右侧添加按钮 -->
      <button 
        ref="addRightBtnRef"
        class="node-add-btn node-add-btn-right nodrag"
        :title="translateUi('canvas.imageNode.clickAddLongDrag')"
        @mousedown="handleAddRightMouseDown"
      >
        +
      </button>
    </div>
    
    <!-- 底部配置面板（选中时显示） - 黑白现代风格 -->
    <Teleport to="body" :disabled="!isConfigPanelExpanded">
    <div
      v-show="showConfigPanel && !showSpeedEditor"
      ref="configPanelRef"
      class="audio-config-panel"
      :class="{
        'config-panel': showConfigPanel && !showSpeedEditor,
        'config-panel-expanded': isConfigPanelExpanded,
        'canvas-fixed-prompt-panel': isPromptInputFixedScale && !isConfigPanelExpanded
      }"
      :style="[{ '--config-panel-scale': configPanelScale, marginLeft: speechOffset ? speechOffset + 'px' : undefined }, promptInputFixedScaleStyle]"
      @mousedown.stop
      @wheel="handleConfigPanelWheel($event, isConfigPanelExpanded)"
    >
      <button
        class="config-expand-btn"
        type="button"
        :title="isConfigPanelExpanded ? translateUi('uiMessages.m49a90c53c3d5') : translateUi('uiMessages.mbe61c8937aa2')"
        :aria-label="isConfigPanelExpanded ? translateUi('uiMessages.m49a90c53c3d5') : translateUi('uiMessages.mbe61c8937aa2')"
        @click.stop="toggleConfigPanelExpanded"
      >
        <svg v-if="!isConfigPanelExpanded" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 3h6v6" />
          <path d="M21 3l-7 7" />
          <path d="M9 21H3v-6" />
          <path d="M3 21l7-7" />
        </svg>
        <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 14h6v6" />
          <path d="M10 14l-7 7" />
          <path d="M20 10h-6V4" />
          <path d="M14 10l7-7" />
        </svg>
      </button>
      <!-- 音乐生成配置（与视频/图像节点一致，生成后仍可继续输入和提交） -->
      <div class="music-gen-panel">
        <SpeechControls v-if="(speechProvider || props.data.speechResult) && showConfigPanel" :key="selectedMusicModel"
          :provider="speechProvider" :input="speech" :options="speechOptions" :issue="speechError"
          :references="speechReferenceCards" :available-media="musicAssetTypes" :prompt="musicPrompt"
          :model="selectedMusicModel" :toolbar-target="speechToolbarTarget"
          :add-reference="addSeedAudioReference" :readonly="props.data?.readonly"
          @insert-reference="insertSpeechReferenceTag" @remove-reference="removeSpeechReference"
          @hover-reference="handleSpeechReferenceHover" @leave-reference="onHoverEnd"
          @import-text="handlePromptTranslated"
          :preview-cost="speechProvider === 'seed' ? musicPointsCost : undefined"
          :generate-preview="speechProvider === 'seed' ? generateSeedVoicePreview : undefined"
          :result="props.data.speechResult" :selected-url="props.data.audioUrl"
          :separation="data.audioCapability === 'separate'"
          @split-tracks="applySeedToolResult(canvasStore, id, data.speechResult)"
          @patch="updateSpeechOptions" @busy="speechBusy = $event"
          @select="selectRunningHubMusicResult" />
        <div v-if="!speechProvider && !isLongCatVoiceClone" class="speech-tone-toolbar nodrag" @mousedown.prevent.stop>
          <button
            type="button"
            class="speech-tone-trigger"
            :aria-expanded="isSpeechToneMenuOpen"
            @click.stop="isSpeechToneMenuOpen = !isSpeechToneMenuOpen; isSpeechPauseMenuOpen = false; isParalinguisticMenuOpen = false"
          >{{ translateUi('uiMessages.m211dc694fccb') }}</button>
          <div v-if="isSpeechToneMenuOpen" class="speech-tone-menu" @mousedown.prevent @click.stop>
            <section v-for="group in speechToneGroups" :key="group.label" class="speech-tone-group">
              <div class="speech-tone-group-label">{{ group.label }}</div>
              <div class="speech-tone-options">
                <button
                  v-for="tone in group.tones"
                  :key="tone.token"
                  type="button"
                  :title="tone.token"
                  @click="insertSpeechTone(tone)"
                >{{ tone.label }}</button>
              </div>
            </section>
          </div>
          <div v-if="isMiniMaxAudio && audioCapability === 'tts'" class="minimax-speech-tools">
            <div class="speech-tool">
              <button
                type="button"
                class="speech-tone-trigger"
                :aria-expanded="isSpeechPauseMenuOpen"
                @click.stop="isSpeechPauseMenuOpen = !isSpeechPauseMenuOpen; isSpeechToneMenuOpen = false; isParalinguisticMenuOpen = false"
              >{{ translateUi('uiMessages.mcaf373c78e6e') }}</button>
              <div v-if="isSpeechPauseMenuOpen" class="speech-tone-menu speech-pause-menu" @mousedown.prevent @click.stop>
                <div class="speech-tone-group-label">{{ translateUi('uiMessages.ma0e056b019d8') }}</div>
                <div class="speech-tone-options">
                  <button
                    v-for="seconds in speechPauseOptions"
                    :key="seconds"
                    type="button"
                    :title="formatSpeechPauseToken(seconds)"
                    @click="insertSpeechPause(seconds)"
                  >{{ seconds.toFixed(seconds % 1 === 0 ? 1 : 2).replace(/0$/, '') }}s</button>
                </div>
                <div class="speech-pause-custom">
                  <input
                    v-model="customSpeechPauseSeconds"
                    type="number"
                    min="0.01"
                    step="0.01"
                    :placeholder="translateUi('uiMessages.m46a019884515')"
                    :aria-label="translateUi('uiMessages.m60f3b0953420')"
                    @mousedown.stop
                    @keydown.enter.prevent="insertSpeechPause(customSpeechPauseSeconds)"
                  />
                  <span>{{ translateUi('time.seconds') }}</span>
                  <button type="button" :disabled="!formatSpeechPauseToken(customSpeechPauseSeconds)" @click="insertSpeechPause(customSpeechPauseSeconds)">{{ translateUi('uiMessages.m4268493cd34f') }}</button>
                </div>
              </div>
            </div>
            <div class="speech-tool">
              <button
                type="button"
                class="speech-tone-trigger"
                :aria-expanded="isParalinguisticMenuOpen"
                @click.stop="isParalinguisticMenuOpen = !isParalinguisticMenuOpen; isSpeechToneMenuOpen = false; isSpeechPauseMenuOpen = false"
              >{{ translateUi('uiMessages.m294d754f0e6e') }}</button>
              <div v-if="isParalinguisticMenuOpen" class="speech-tone-menu paralinguistic-menu" @mousedown.prevent @click.stop>
                <div class="speech-tone-group-label">{{ translateUi('uiMessages.mb5613194f4ca') }}</div>
                <div class="speech-tone-options paralinguistic-options">
                  <button
                    v-for="cue in paralinguisticCues"
                    :key="cue"
                    type="button"
                    :title="getVoiceOptionLabel(cue)"
                    @click="insertParalinguisticCue(cue)"
                  >{{ getVoiceOptionLabel(cue) }}</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 参考音频，与视频节点参考素材区保持相同层级 -->
        <div v-if="!speechProvider" class="audio-reference-section">
          <div class="audio-reference-header">
            <span class="audio-reference-label">{{ translateUi('canvas.audioNode.refAudio') }}</span>
            <span class="audio-reference-hint">{{ translateUi('uiMessages.m7efb5eb0dd74') }}</span>
          </div>
          <div class="audio-reference-list">
            <TextReferenceCards :items="textReferences" :readonly="props.data.readonly" @remove="canvasStore.removeEdge" />
            <div
              v-if="inheritedAudioUrl"
              class="audio-reference-item nodrag"
              :title="translateUi('uiMessages.mdc1c65e31609')"
              role="button"
              tabindex="0"
              @mousedown.stop
              @click="insertAudioReferenceTag"
              @keydown.enter.prevent="insertAudioReferenceTag"
              @mouseenter="onAudioHoverStart(inheritedAudioUrl, $event)"
              @mouseleave="onHoverEnd"
            >
              <span class="audio-reference-icon">♪</span>
              <span class="audio-reference-tag">@{{ mentionLabel('audio', 1, currentLanguage) }}</span>
              <button class="audio-reference-remove" type="button" :title="translateUi('uiMessages.mf4a9db54fe54')" :aria-label="translateUi('uiMessages.mf4a9db54fe54')" @click.stop="removeReferenceAudio">×</button>
            </div>
            <button class="audio-reference-add nodrag" type="button" @click="handleAddLeftClick">
              <span class="audio-reference-add-icon">+</span>
              <span>{{ translateUi('common.add') }}</span>
            </button>
          </div>
        </div>

        <!-- 大文本输入区 -->
        <div v-if="speech.mode === 'design'" class="prompt-area voice-description-area">
          <textarea class="prompt-textarea" rows="2" maxlength="500" aria-label="音色描述"
            placeholder="描述音色（4–500 字），例如温暖、明亮的年轻女声，语速舒缓，带一点气声。"
            :value="speechOptions.description" :readonly="props.data?.readonly"
            @input="updateSpeechOptions({ description: $event.target.value })" @keydown.stop @wheel.stop @dblclick.stop />
        </div>
        <div v-if="speech.mode === 'video_dubbing'" class="prompt-area">
          <p class="speech-mode-example">{{ audioPromptPlaceholder }}</p>
        </div>
        <div v-show="speech.mode !== 'video_dubbing'" class="prompt-area">
          <div
            :key="promptEditorRenderKey"
            ref="promptTextareaRef"
            class="prompt-textarea"
            :class="{ 'is-empty': !musicPrompt }"
            contenteditable="true"
            role="textbox"
            aria-multiline="true"
            :data-placeholder="audioPromptPlaceholder"
            :aria-placeholder="audioPromptPlaceholder"
            @keydown="handleMusicKeyDown"
            @wheel="handlePromptWheel"
            @copy="copyPromptEditorSelection"
            v-on="promptHistory"
            @beforeinput="handleMusicBeforeInput"
            @input="handleMusicInput"
            @compositionstart="handleMusicCompositionStart"
            @compositionend="handleMusicCompositionEnd"
            @mousedown="markPromptTextareaResizeIntent"
            @dblclick.stop
          >
            <span
              v-for="(seg, i) in highlightedMusicPromptSegments"
              :key="i"
              class="prompt-highlight-segment"
              :class="{ 'is-prompt-tag-slot': seg.isTag }"
              :data-prompt-segment-index="i"
              :data-prompt-segment-start="seg.start"
              :data-prompt-segment-end="seg.end"
              :data-prompt-mention="seg.isTag ? seg.text : undefined"
              :contenteditable="seg.isTag ? 'false' : undefined"
            ><PromptMediaTag
              v-if="seg.isTag"
              inline
              :text="seg.text"
              :media="seg.media"
              @mouseenter="handleSpeechReferenceHover(seg.media, $event)"
              @mouseleave="onHoverEnd"
            /><template v-else>{{ seg.text }}</template></span>
            <span v-if="musicPrompt.endsWith('\n')" data-prompt-line-end contenteditable="false" aria-hidden="true" style="display: inline-block"></span>
          </div>
          <PromptMentionPopup
            v-if="musicMention && !props.data.readonly && (musicMentionItems.length || musicAssetTypes.length)"
            ref="assetPopup"
            visible
            :target-id="props.id"
            :asset-types="musicAssetTypes"
            :items="musicMentionItems"
            :active-index="musicMentionIndex"
            :position="musicMention.position"
            @select="selectMusicMention"
            @close="musicMention = null"
            @update:active-index="musicMentionIndex = $event"
          />
        </div>
        
        <!-- 控制栏 -->
        <div class="control-bar">
          <!-- 模型选择器：左侧分组，右侧对应模型 -->
          <div class="model-selector" ref="musicModelSelectorRef" @click.stop>
            <button
              type="button"
              class="model-trigger"
              :title="currentMusicModelConfig?.label"
              :disabled="!visibleMusicModels.length"
              :aria-expanded="isMusicModelDropdownOpen"
              @click="toggleMusicModelDropdown"
            >
              <span v-if="currentMusicModelConfig?.icon && currentMusicModelConfig.icon !== '♫'" class="model-icon" aria-hidden="true">{{ currentMusicModelConfig.icon }}</span>
              <Music2 v-else class="model-icon" :size="14" aria-hidden="true" />
              <span class="model-name">{{ currentMusicModelConfig?.label || translateUi(visibleMusicModels.length ? 'uiMessages.m1afed6a81a25' : 'directorStudio.modelLibrary.empty') }}</span>
              <ChevronDown v-if="visibleMusicModels.length" class="model-arrow" :size="12"
                :class="{ rotate: isMusicModelDropdownOpen }" aria-hidden="true" />
            </button>

            <!-- 模型下拉列表 -->
            <Transition name="dropdown-fade">
              <div 
                v-if="isMusicModelDropdownOpen && visibleMusicModels.length"
                class="model-dropdown-list"
                :class="{ 'dropdown-up': dropdownDirection === 'up', 'dropdown-down': dropdownDirection === 'down', 'audio-vendor-layout': audioModelGroups.length > 1 }"
                @wheel="handleDropdownWheel"
              >
                <div v-if="audioModelGroups.length > 1" class="audio-group-column">
                  <button
                    v-for="group in audioModelGroups"
                    :key="group.value"
                    type="button"
                    class="audio-group-item"
                    :class="{ active: selectedAudioGroup === group.value }"
                    @click.stop="selectedAudioGroup = group.value"
                  >
                    <span class="audio-group-logo">{{ group.logo || group.name.charAt(0) }}</span>
                    <span class="audio-group-name">{{ group.name }}</span>
                  </button>
                </div>
                <div class="audio-model-column">
                  <div
                    v-for="m in currentAudioGroupModels"
                    :key="m.value"
                    class="model-option model-dropdown-item"
                    :class="{ 'active': selectedMusicModel === m.value }"
                    @click="selectMusicModel(m.value)"
                  >
                    <div class="model-item-main">
                      <span class="model-item-icon">{{ m.icon || '♫' }}</span>
                      <div class="model-item-content">
                        <span class="option-name model-item-label">{{ m.label }}</span>
                        <span v-if="m.description" class="option-desc model-item-desc">{{ m.description }}</span>
                      </div>
                      <span class="model-audio-stats model-item-meta">
                        <span class="signal-percent">{{ formatModelSuccessRate(m.value) }}</span>
                        <span v-if="formatModelAvgDuration(m.value)" class="model-duration-text">
                          {{ formatModelAvgDuration(m.value) }}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </Transition>
          </div>

          <div v-if="speechProvider" ref="speechToolbarTarget"></div>
          <button
            v-if="speechProvider === 'seed' && ['generate', 'video_voiceover'].includes(speech.mode)"
            type="button"
            class="speech-timestamp-button nodrag"
            :disabled="props.data?.readonly"
            title="[0.0s:3.0s]"
            @mousedown.prevent
            @click.stop="insertMusicEditorPlainText('[0.0s:3.0s]')"
          >
            <Clock3 :size="14" aria-hidden="true" />
            {{ translateUi('canvas.audioNode.timestamp') }}
          </button>


          <div
            v-if="!isLongCatVoiceClone && (audioCapability === 'voice_design' || audioCapability === 'voice_clone')"
            ref="voiceStyleSelectorRef"
            class="voice-style-selector"
            @mousedown.stop
            @click.stop
          >
            <button type="button" class="voice-style-trigger" @click="toggleVoiceStyleDropdown">
              <span>{{ voiceStyleTriggerLabel }}</span>
              <span class="voice-style-trigger-arrow" :class="{ 'arrow-up': isVoiceStyleDropdownOpen }">⌃</span>
            </button>
            <Transition name="dropdown-fade">
              <div
                v-if="isVoiceStyleDropdownOpen"
                class="voice-style-dropdown-panel"
                :class="{ 'dropdown-up': voiceStyleDropdownDirection === 'up' }"
                @wheel.stop
              >
                <div class="voice-style-dropdown-title">
                  <span>{{ voiceStylePanelTitle }}</span>
                  <button type="button" class="voice-style-reset-all" @click="resetVoiceDesignStyle">{{ translateUi('uiMessages.md65660b3f442') }}</button>
                </div>
                <div class="voice-style-flat-grid">
                  <section v-for="field in voiceDesignFields" :key="field.key" class="voice-style-flat-section">
                    <div class="voice-style-flat-heading"><span>{{ field.label }}</span><button type="button" class="voice-style-reset" :disabled="!getVoiceStyleFieldValue(field.key)" @click="resetVoiceDesignField(field.key)">{{ translateUi('common.reset') }}</button></div>
                    <button type="button" class="voice-style-field-trigger" @click="toggleVoiceStyleFieldDropdown(field.key, $event)">
                      <span>{{ getVoiceOptionLabel(getVoiceStyleFieldValue(field.key)) || translateUi('uiMessages.mda590a8fe3ce') }}</span>
                      <span class="voice-style-field-arrow" :class="{ 'arrow-up': openVoiceStyleField === field.key }">⌃</span>
                    </button>
                    <Transition name="dropdown-fade">
                      <div v-if="openVoiceStyleField === field.key" class="voice-style-field-dropdown" :class="{ 'dropdown-up': voiceStyleFieldDropdownDirection === 'up' }" @wheel.stop>
                        <div class="voice-style-field-dropdown-title">{{ field.label }}</div>
                        <button v-for="option in field.options" :key="option" type="button" class="voice-style-field-dropdown-item" :class="{ active: getVoiceStyleFieldValue(field.key) === option }" @click="selectVoiceStyleField(field.key, option)">{{ getVoiceOptionLabel(option) }}</button>
                      </div>
                    </Transition>
                  </section>
                </div>

                <div class="voice-style-custom-input">
                  <span>{{ translateUi('uiMessages.m798e6dbde7b2') }} <button type="button" class="voice-style-reset" :disabled="!voiceCustomDescription" @click.prevent="voiceCustomDescription = ''">{{ translateUi('common.reset') }}</button></span>
                  <textarea v-model="voiceCustomDescription" rows="4" :placeholder="translateUi('uiMessages.mc33b30fa2895')"></textarea>
                </div>
                <div class="saved-voice-style-section">
                  <div class="saved-voice-style-heading"><span>{{ translateUi('uiMessages.m2ce57553d6f8') }}</span><small>{{ savedVoiceStyles.length }}/10</small></div>
                  <div class="saved-voice-style-save-row">
                    <input v-model="voiceStyleSaveName" type="text" maxlength="24" :placeholder="translateUi('uiMessages.m7bb12d8f8632')" @keyup.enter="saveVoiceDesignStyle">
                    <button type="button" :disabled="!voiceDesignStyle || savedVoiceStyles.length >= 10" @click="saveVoiceDesignStyle">{{ translateUi('uiMessages.m1774adc04c7c') }}</button>
                  </div>
                  <p class="saved-voice-style-limit">{{ translateUi('uiMessages.m794f92d01437') }}</p>
                  <div v-if="savedVoiceStyles.length" class="saved-voice-style-list">
                    <div v-for="style in savedVoiceStyles" :key="style.id" class="saved-voice-style-item">
                      <button type="button" class="saved-voice-style-apply" :title="[style.ageGender, style.texture, style.mood].filter(Boolean).join('，')" @click="applySavedVoiceDesignStyle(style)">{{ style.name }}</button>
                      <button type="button" class="saved-voice-style-remove" :aria-label="translateUi('uiMessages.md744d0a49097', { value1: (style.name) })" @click="removeSavedVoiceDesignStyle(style)">×</button>
                    </div>
                  </div>
                </div>
              </div>
            </Transition>
          </div>

          <button
            v-if="!speechProvider && audioCapability === 'tts'"
            type="button"
            class="voice-preset-trigger"
            :title="isMiniMaxAudio ? translateUi('uiMessages.mefe5bd71ca4c') : (inheritedAudioUrl ? translateUi('uiMessages.m68efb4c6e563') : translateUi('uiMessages.m316a68378d2a'))"
            @click="showVoicePresetPicker = true"
          >
            <span class="voice-preset-icon">♬</span>
            <span>{{ !isMiniMaxAudio && inheritedAudioUrl ? translateUi('uiMessages.mfa2623f65834') : voicePresetTriggerLabel }}</span>
            <span class="voice-preset-arrow">▾</span>
          </button>
          
          <div class="audio-send-controls">
            <!-- 字数统计 -->
            <span v-if="speech.mode !== 'video_dubbing'" class="char-count">{{ speechProvider ? [...speechPrompt].length : musicPrompt.length }}/{{ audioPromptLimit }}</span>

            <PromptTranslateButton v-if="speech.mode !== 'video_dubbing'" :text="musicPrompt" @translated="handlePromptTranslated" />

            <!-- 积分显示 -->
            <div v-if="currentMusicModelConfig" class="points-badge">
              <span class="points-value">{{ formatPoints(musicPointsCost) }}{{ isLongCatVoiceClone ? '' : translateUi('user.points') }}</span>
            </div>

            <!-- 生成按钮 -->
            <button
              class="gen-btn"
              :disabled="isGeneratingMusic || !canGenerateCurrentAudio"
              @click="handleGenerateMusic"
            >
              <svg v-if="!isGeneratingMusic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <path d="M12 19V5M5 12l7-7 7 7"/>
              </svg>
              <span v-else class="loading-dots">···</span>
            </button>
          </div>
        </div>
        
        <div v-if="isRunningHubSuno6" class="advanced-options">
          <div class="option-row vertical">
            <span class="option-label">{{ translateUi('uiMessages.mcd2914ce0f5a') }}</span>
            <select v-model="sunoV6Params.operation" class="option-input">
              <option v-for="operation in RUNNINGHUB_SUNO6_OPERATIONS" :key="operation.id" :value="operation.id">{{ operation.label }}</option>
            </select>
            <span class="option-hint">{{ sunoV6Operation.id === 'sounds' ? translateUi('uiMessages.mdb68c7974bfe') : translateUi('uiMessages.m3649a3807d26') }}</span>
          </div>
          <div v-if="['custom', 'wild-custom', 'mini-custom'].includes(sunoV6Params.operation)" class="option-row vertical">
            <span class="option-label">{{ translateUi('uiMessages.mb790dd783b17') }}</span>
            <input v-model="title" type="text" maxlength="80" class="option-input" :placeholder="translateUi('uiMessages.m05ccb0a0013e')" />
            <input v-model="tags" type="text" maxlength="1000" class="option-input" :placeholder="translateUi('uiMessages.ma8b94eff55a1')" />
          </div>
          <div v-if="['inspo'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.m0f6ed399df28') }}</span><input v-model="sunoV6Params.audioUrls" class="option-input" placeholder="https://...mp3, https://...wav" /></div>
          <div v-if="['upload', 'upload-cover', 'upload-extend'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.me4eeff97fedf') }}</span><input v-model="sunoV6Params.audioUrl" class="option-input" placeholder="https://...mp3" /></div>
          <div v-if="['extend', 'cover', 'add-instrumental', 'add-vocals', 'add-stem', 'replace-section', 'sample'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.mdfbf9724f7ce') }}</span><input v-model="sunoV6Params.sourceTaskId" class="option-input" placeholder="RunningHub taskId" /></div>
          <div v-if="['extend', 'cover', 'add-instrumental', 'add-vocals', 'add-stem', 'replace-section', 'sample'].includes(sunoV6Params.operation)" class="option-row"><input v-model="sunoV6Params.audioIndex" type="number" min="1" max="20" class="option-input" :placeholder="translateUi('uiMessages.m9d184718ab62')" /></div>
          <div v-if="['mashup'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.m2d03322e7af4') }}</span><input v-model="sunoV6Params.sourceTaskIds" class="option-input" placeholder="taskId1, taskId2" /></div>
          <div v-if="sunoV6Params.operation === 'mashup'" class="option-row"><input v-model="sunoV6Params.audioIndexes" class="option-input" :placeholder="translateUi('uiMessages.mc9a3ef407adc')" /><label class="toggle-switch"><input type="checkbox" v-model="sunoV6Params.instrumental" /><span class="toggle-slider"></span></label><span class="option-label">{{ translateUi('uiMessages.m7fd91a209fd4') }}</span></div>
          <div v-if="['replace-section', 'sample'].includes(sunoV6Params.operation)" class="option-row"><input v-model="sunoV6Params.startS" class="option-input" :placeholder="translateUi('uiMessages.mded68044615c')" /><input v-model="sunoV6Params.endS" class="option-input" :placeholder="translateUi('uiMessages.mfb51ab46a2e9')" /></div>
          <div v-if="sunoV6Params.operation === 'replace-section'" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.mfa74a928e7ef') }}</span><textarea v-model="sunoV6Params.infillLyrics" maxlength="5000" class="option-input" rows="3" :placeholder="translateUi('uiMessages.m342ddc80ac79')"></textarea></div>
          <div v-if="['upload-extend', 'extend'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.m8d7e54ea4224') }}</span><input v-model="sunoV6Params.continueAt" type="number" min="1" :max="sunoV6Params.operation === 'extend' ? 3600 : 479" class="option-input" /></div>
          <div v-if="sunoV6Params.operation === 'upload-cover'" class="option-row"><select v-model="sunoV6Params.custom" class="option-input"><option value="">{{ translateUi('uiMessages.maa76f7cbb9cc') }}</option><option value="true">{{ translateUi('uiMessages.m08e541f2d681') }}</option><option value="false">{{ translateUi('uiMessages.m41aecd3b50b7') }}</option></select><label class="toggle-switch"><input type="checkbox" v-model="sunoV6Params.instrumental" /><span class="toggle-slider"></span></label><span class="option-label">{{ translateUi('uiMessages.m7fd91a209fd4') }}</span></div>
          <div v-if="['upload-cover', 'extend', 'cover', 'add-instrumental', 'add-vocals', 'add-stem', 'mashup', 'sample'].includes(sunoV6Params.operation)" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.ma37455390046') }}</span><input v-model="sunoV6Params.gptDescription" maxlength="3000" class="option-input" :placeholder="translateUi('uiMessages.m2aaf4cd5348b')" /></div>
          <div v-if="sunoV6Params.operation === 'sounds'" class="option-row"><input v-model="sunoV6Params.bpm" type="number" min="1" max="300" class="option-input" :placeholder="translateUi('uiMessages.m2b8fe88c35fd')" /><select v-model="sunoV6Params.soundType" class="option-input"><option value="">{{ translateUi('uiMessages.mcebc6c915f14') }}</option><option value="one-shot">{{ translateUi('uiMessages.m3de42d7c68d4') }}</option><option value="loop">{{ translateUi('uiMessages.mad3221dd6681') }}</option></select><input v-model="sunoV6Params.musicalKey" class="option-input" :placeholder="translateUi('uiMessages.mcd8cbedbffbc')" /></div>
          <div v-if="sunoV6Params.operation !== 'upload'" class="option-row"><select v-model="sunoV6Params.version" class="option-input"><option value="">{{ translateUi('uiMessages.mda4551aa7e3a') }}</option><option value="v6">v6</option><option value="v6-wild">v6-wild</option><option value="v6-mini">v6-mini</option></select><select v-model="sunoV6Params.audioFormat" class="option-input"><option value="">{{ translateUi('uiMessages.mc470569b98a9') }}</option><option value="mp3">mp3</option><option value="m4a">m4a</option><option value="wav">wav</option></select><select v-if="sunoV6Params.operation !== 'sounds'" v-model="sunoV6Params.variety" class="option-input"><option value="">{{ translateUi('uiMessages.me8544ca64755') }}</option><option value="off">off</option><option value="normal">normal</option><option value="high">high</option><option value="extra">extra</option><option value="max">max</option></select></div>
          <div v-if="['custom', 'wild-custom', 'mini-custom', 'inspo', 'upload-cover', 'extend', 'cover', 'add-instrumental', 'add-vocals', 'add-stem', 'mashup', 'upload-extend', 'sample'].includes(sunoV6Params.operation)" class="option-row"><input v-model="sunoV6Params.styleWeight" type="number" min="0" max="1" step="0.01" class="option-input" :placeholder="translateUi('uiMessages.m9d368d64bf32')" /><input v-model="sunoV6Params.weirdness" type="number" min="0" max="1" step="0.01" class="option-input" :placeholder="translateUi('uiMessages.m9fc7f76fac0d')" /><input v-model="sunoV6Params.audioWeight" type="number" min="0" max="1" step="0.01" class="option-input" :placeholder="translateUi('uiMessages.m95c042475ce3')" /></div>
          <div v-if="['custom', 'wild-custom', 'mini-custom', 'upload-cover', 'extend', 'cover', 'upload-extend', 'sample'].includes(sunoV6Params.operation)" class="option-row"><input v-model="sunoV6Params.customModelId" class="option-input" :placeholder="translateUi('uiMessages.mb5879f4251a8')" /><input v-model="sunoV6Params.personaId" class="option-input" placeholder="Persona ID" /><input v-model="sunoV6Params.duration" type="number" min="10" max="360" class="option-input" :placeholder="translateUi('uiMessages.m122d0224f426')" /></div>
          <div v-if="['custom', 'wild-custom', 'mini-custom', 'upload-cover', 'extend', 'cover', 'add-instrumental', 'add-vocals', 'add-stem', 'mashup', 'sample'].includes(sunoV6Params.operation)" class="option-row"><label class="toggle-switch"><input type="checkbox" v-model="sunoV6Params.autoLyrics" /><span class="toggle-slider"></span></label><span class="option-label">{{ translateUi('uiMessages.m2629c27ebf51') }}</span><select v-model="sunoV6Params.vocalGender" class="option-input"><option value="">{{ translateUi('uiMessages.mbaf81c80b04d') }}</option><option value="m">{{ translateUi('uiMessages.m221a8fbb1cc2') }}</option><option value="f">{{ translateUi('uiMessages.m12a25ecd3917') }}</option><option value="Male">Male</option><option value="Female">Female</option></select></div>
          <div v-if="['custom', 'wild-custom', 'mini-custom', 'inspo', 'upload-cover', 'extend', 'cover', 'upload-extend', 'add-instrumental', 'add-vocals', 'replace-section', 'add-stem', 'mashup', 'sample'].includes(sunoV6Params.operation)" class="option-row"><label v-if="['custom', 'wild-custom', 'mini-custom'].includes(sunoV6Params.operation)" class="toggle-switch"><input type="checkbox" v-model="makeInstrumental" /><span class="toggle-slider"></span></label><span v-if="['custom', 'wild-custom', 'mini-custom'].includes(sunoV6Params.operation)" class="option-label">{{ translateUi('uiMessages.m7fd91a209fd4') }}</span><label class="toggle-switch"><input type="checkbox" v-model="sunoV6Params.maxMode" /><span class="toggle-slider"></span></label><span class="option-label">{{ translateUi('uiMessages.me1f92093fa68') }}</span></div>
          <div v-if="props.data.runninghubMusicResults?.length > 1" class="option-row vertical"><span class="option-label">{{ translateUi('uiMessages.me6a13ba0d7d5') }}</span><div class="mode-tabs"><button v-for="(result, resultIndex) in props.data.runninghubMusicResults" :key="result.task_id" type="button" :title="result.title" :class="['mode-tab', { active: props.data.audioUrl === result.audio_url }]" @click="selectRunningHubMusicResult(result)">{{ translateUi('uiMessages.m51f94c574f13', { value1: (resultIndex + 1) }) }}</button></div></div>
        </div>

        <div v-else-if="isRunningHubMusic" class="advanced-options">
          <div class="option-row vertical">
            <span class="option-label">{{ translateUi('uiMessages.m1df469d3026a', { value1: (isRunningHubCustom ? translateUi('uiMessages.m94b33f6aadc1') : translateUi('uiMessages.m968333deb095')) }) }}</span>
            <input v-model="title" type="text" maxlength="80" class="option-input" :placeholder="isRunningHubCustom ? translateUi('uiMessages.m1d73dfcf92e3') : translateUi('uiMessages.ma5ac09ebd7a9')" />
          </div>
          <div v-if="isRunningHubCustom" class="option-row vertical">
            <span class="option-label">{{ translateUi('uiMessages.m911b6fa78f76') }}</span>
            <input v-model="tags" type="text" maxlength="1000" class="option-input" placeholder="pop, acoustic, cinematic, female vocal" />
          </div>
          <div v-else class="option-row">
            <span class="option-label">{{ translateUi('uiMessages.m6349749823c9') }}</span>
            <label class="toggle-switch"><input type="checkbox" v-model="makeInstrumental" /><span class="toggle-slider"></span></label>
          </div>
          <div v-if="props.data.runninghubMusicResults?.length > 1" class="option-row vertical">
            <span class="option-label">{{ translateUi('uiMessages.me6a13ba0d7d5') }}</span>
            <div class="mode-tabs">
              <button v-for="(result, resultIndex) in props.data.runninghubMusicResults" :key="result.task_id" type="button" :title="result.title" :class="['mode-tab', { active: props.data.audioUrl === result.audio_url }]" @click="selectRunningHubMusicResult(result)">{{ translateUi('uiMessages.m51f94c574f13', { value1: (resultIndex + 1) }) }}</button>
            </div>
          </div>
        </div>

        <!-- 展开/收起按钮 -->
        <div v-if="isLongCatVoiceClone" class="option-hint">{{ longCatVoiceInputError || translateUi('uiMessages.m95c833c6f30d', { value1: (referenceAudioDuration.toFixed(2)) }) }}</div>
        <button v-else-if="!speechProvider" class="collapse-trigger" @click="showAdvancedOptions = !showAdvancedOptions">
          <span class="collapse-icon" :class="{ 'expanded': showAdvancedOptions }">∧</span>
          <span>{{ showAdvancedOptions ? translateUi('common.collapse') : translateUi('common.expand') }}</span>
        </button>
        
        <!-- 高级选项 -->
        <Transition name="slide-down">
          <div v-if="showAdvancedOptions && isRunningHubMusic" class="advanced-options">
            <div class="option-row vertical">
              <span class="option-label">{{ translateUi('uiMessages.m97cb7a5ad576') }}</span>
              <input v-model="runninghubWebhookUrl" type="url" class="option-input" placeholder="https://example.com/webhook" />
            </div>
          </div>
          <div v-else-if="showAdvancedOptions && !audioCapability" class="advanced-options">
            <!-- 纯音乐开关 -->
            <div class="option-row">
              <span class="option-label">{{ translateUi('uiMessages.m7fd91a209fd4') }}</span>
              <label class="toggle-switch">
                <input type="checkbox" v-model="makeInstrumental" />
                <span class="toggle-slider"></span>
              </label>
            </div>
            
            <!-- 生成模式 -->
            <div class="option-row">
              <span class="option-label">{{ translateUi('uiMessages.m29ccb4125180') }}</span>
              <div class="mode-tabs">
                <button :class="['mode-tab', { active: !customMode }]" @click="customMode = false">{{ translateUi('uiMessages.m674a5c6c5653') }}</button>
                <button :class="['mode-tab', { active: customMode }]" @click="customMode = true">{{ translateUi('uiMessages.m4eafa9e925b3') }}</button>
              </div>
            </div>
            
            <!-- 歌名（仅自定义模式） -->
            <div v-if="customMode" class="option-row vertical">
              <span class="option-label">{{ translateUi('uiMessages.ma01594f78908') }}</span>
              <input v-model="title" type="text" class="option-input" :placeholder="translateUi('uiMessages.m2ab32f08a7a0')" />
            </div>
            
            <!-- 风格标签 -->
            <div class="option-row vertical">
              <span class="option-label">{{ translateUi('uiMessages.md9f346832c6f') }}</span>
              <MusicTagsSelector v-model="tags" />
            </div>
            
            <!-- 排除标签 -->
            <div class="option-row vertical">
              <span class="option-label">{{ translateUi('uiMessages.m323733c668f3') }}</span>
              <input v-model="negativeTags" type="text" class="option-input" :placeholder="translateUi('uiMessages.m07a7f1dd375a')" />
            </div>
          </div>
          <div v-else-if="!speechProvider && !isLongCatVoiceClone && showAdvancedOptions && (audioCapability === 'voice_clone' || audioCapability === 'tts')" class="advanced-options">
            <div class="option-row vertical">
              <span class="option-label">{{ translateUi('uiMessages.m3cc6ae6e9c83') }}</span>
              <span class="option-hint">{{ inheritedVoiceId ? translateUi('uiMessages.mb2ee431ae57f', { value1: (inheritedVoiceId) }) : inheritedAudioUrl ? translateUi('uiMessages.m1591c33f33bb') : translateUi('uiMessages.m075c372dbf07') }}</span>
            </div>
          </div>
        </Transition>
      </div>
      
    </div>
    </Teleport>
    <Teleport to="body">
      <div v-if="isFullscreenPreview" class="audio-fullscreen-preview-overlay" @click="closeFullscreenPreview">
        <div class="audio-fullscreen-preview-container" @click.stop>
          <span class="audio-fullscreen-preview-title">{{ audioTitle }}</span>
          <audio :src="audioUrl" controls autoplay class="audio-fullscreen-preview-player"></audio>
          <button class="audio-fullscreen-preview-close" :title="translateUi('uiMessages.m1eb05d311508')" @click="closeFullscreenPreview">✕</button>
        </div>
      </div>
      <AudioEditorModal
        v-if="showAudioEditor"
        :audio-url="audioUrl"
        :title="audioTitle"
        :duration="duration"
        @close="showAudioEditor = false"
        @submit="handleAudioEditorSubmit"
      />
      <VoicePresetPicker
        v-if="showVoicePresetPicker"
        :model-value="selectedVoicePreset"
        :reading-texts="voiceCloneReadingTexts"
        :provider="isMiniMaxAudio ? 'minimax' : isFishAudio ? 'fish' : 'coze'"
        :model="selectedMusicModel"
        :clone-points-cost="voiceClonePointsCost"
        :space-type="voiceCloneSpaceParams.spaceType"
        :team-id="voiceCloneSpaceParams.teamId || ''"
        @close="showVoicePresetPicker = false"
        @select="selectVoicePreset"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.audio-node {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: visible;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  contain: layout style;
}

/* ========== 音频工具栏（与 ImageNode 的 image-toolbar 保持一致） ========== */
.audio-toolbar {
  position: absolute;
  bottom: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  border-radius: 20px;
  padding: 6px 12px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  z-index: 1000;
  pointer-events: auto;
}

.audio-toolbar .toolbar-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border: none;
  background: transparent;
  color: var(--canvas-text-secondary);
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  transition: background-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
}

.audio-toolbar .toolbar-btn:hover:not(:disabled) {
  background: #3a3a3a;
  color: #fff;
}

.audio-toolbar .toolbar-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.audio-toolbar .toolbar-btn svg,
.audio-toolbar .lucide-shield-check {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.audio-toolbar .toolbar-btn.icon-only {
  padding: 6px;
}

.audio-toolbar .toolbar-btn.icon-only span {
  display: none;
}

.audio-toolbar .toolbar-divider {
  width: 1px;
  height: 20px;
  background: #3a3a3a;
  margin: 0 6px;
}

/* ========== 全屏音频预览 ========== */
.audio-fullscreen-preview-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.82);
}

.audio-fullscreen-preview-container {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: min(680px, 100%);
  padding: 48px 40px 40px;
  border: 1px solid #4a4a4a;
  border-radius: 20px;
  background: #242424;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}

.audio-fullscreen-preview-title {
  overflow: hidden;
  color: #f5f5f5;
  font-size: 16px;
  font-weight: 500;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.audio-fullscreen-preview-player {
  width: 100%;
}

.audio-fullscreen-preview-close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 32px;
  height: 32px;
  border: 1px solid #4a4a4a;
  border-radius: 50%;
  background: #303030;
  color: #f5f5f5;
  cursor: pointer;
}

.audio-fullscreen-preview-close:hover {
  background: #424242;
}

/* 变速面板 */
.speed-editor {
  position: absolute;
  top: calc(100% + 24px);
  left: 50%;
  z-index: 1100;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 520px;
  padding: 10px 16px;
  transform: translateX(-50%);
  border: 1px solid #3c3c3c;
  border-radius: 20px;
  background: #2a2a2a;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .45);
  pointer-events: auto;
}

.speed-editor-cancel {
  padding: 6px 4px;
  border: 0;
  background: transparent;
  color: #f5f5f5;
  font-size: 16px;
  white-space: nowrap;
  cursor: pointer;
}

.speed-boundary { color: #a3a3a3; font-size: 13px; white-space: nowrap; }
.speed-slider { flex: 1; min-width: 120px; accent-color: #13c2e8; cursor: pointer; }
.speed-number { width: 76px; min-height: 38px; padding: 0 8px; border: 0; border-radius: 10px; background: #4a4a4a; color: #fff; font-size: 16px; font-weight: 600; }
.speed-editor-apply { display: grid; width: 48px; height: 48px; place-items: center; border: 0; border-radius: 12px; background: #f5f5f5; color: #1f1f1f; cursor: pointer; }.speed-editor-apply svg { width: 24px; height: 24px; }

/* 节点标签 */
.node-label {
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 8px;
  text-align: center;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: background-color 0.2s ease;
  user-select: none;
}

.node-label:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--canvas-text-primary, #ffffff);
}

/* 标签编辑输入框 */
.node-label-input {
  color: var(--canvas-text-primary, #ffffff);
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 8px;
  text-align: center;
  background: var(--canvas-bg-tertiary, #1a1a1a);
  border: 1px solid var(--canvas-accent-audio, #a855f7);
  border-radius: 4px;
  padding: 4px 8px;
  outline: none;
  min-width: 60px;
  max-width: 200px;
}

/* 节点包装器 */
.node-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

/* 节点卡片 */
.node-card {
  background: var(--canvas-bg-tertiary, #1a1a1a);
  border: 1px solid var(--canvas-border-subtle, #2a2a2a);
  border-radius: 16px;
  overflow: hidden;
  position: relative;
  display: flex;
  flex-direction: column;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.audio-node:hover .node-card {
  border-color: var(--canvas-border-active, #4a4a4a);
}

.audio-node.selected .node-card {
  border-color: var(--canvas-accent-audio, #a855f7);
  box-shadow: 0 0 0 2px rgba(168, 85, 247, 0.2);
}

.node-card.drag-over {
  border-color: var(--canvas-accent-audio, #a855f7);
  background: rgba(168, 85, 247, 0.1);
}

/* 有输出时 - 无边框设计 */
.audio-node.has-output .node-card {
  background: transparent;
  border: none;
  overflow: visible;
  padding: 0;
  min-height: auto !important;
  height: auto !important;
}

.audio-node.has-output.selected .node-card {
  background: transparent;
  border: none;
  box-shadow: none;
}

/* ========== 彗星环绕发光特效（生成中，与视频/图像节点一致） ========== */
.node-card.is-processing {
  position: relative;
  overflow: visible;
  box-shadow:
    0 0 10px rgba(74, 222, 128, 0.2),
    0 0 20px rgba(74, 222, 128, 0.1),
    inset 0 0 0 1px rgba(74, 222, 128, 0.3);
}

.comet-border {
  position: absolute;
  inset: -4px;
  width: calc(100% + 8px);
  height: calc(100% + 8px);
  pointer-events: none;
  z-index: 10;
  border-radius: 18px;
}

.comet-path {
  stroke-dasharray: 25 75;
  stroke-dashoffset: 0;
  animation: comet-rotate 2.5s linear infinite;
}

@keyframes comet-rotate {
  from { stroke-dashoffset: 100; }
  to { stroke-dashoffset: 0; }
}

/* 主内容区域 */
.node-content {
  flex: 1;
  padding: 16px;
  display: flex;
  flex-direction: column;
  min-height: 200px;
}

/* 处理中预览状态 */
.preview-loading {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 13px;
}

.loading-spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--canvas-border-default, #3a3a3a);
  border-top-color: var(--canvas-accent-primary, #3b82f6);
  border-radius: 50%;
  animation: audio-loading-spin 1s linear infinite;
}

@keyframes audio-loading-spin {
  to { transform: rotate(360deg); }
}

.loading-title {
  color: var(--canvas-text-primary, #fff);
  font-size: 14px;
  font-weight: 500;
}

.processing-duration-text {
  font-size: 13px;
  font-weight: 500;
  color: var(--canvas-accent-primary, #4ade80);
  letter-spacing: 0;
  opacity: 0.9;
}

.loading-hint {
  color: var(--canvas-text-tertiary, #666);
  font-size: 11px;
}

/* 错误/数据丢失状态 */
.error-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 20px;
  text-align: center;
}

.error-state .error-icon {
  font-size: 32px;
  margin-bottom: 12px;
}

.error-state .error-text {
  color: var(--canvas-text-secondary, #999);
  font-size: 13px;
  margin-bottom: 16px;
  line-height: 1.4;
}

.error-state .retry-btn {
  padding: 8px 16px;
  background: var(--canvas-accent-audio, #a855f7);
  color: white;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.error-state .retry-btn:hover {
  opacity: 0.9;
  transform: translateY(-1px);
}

/* 上传进度状态 */
.upload-progress {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.upload-progress .processing-text {
  color: var(--canvas-accent-audio, #a855f7);
  font-size: 14px;
}

/* 生成中状态 */
.generating-state {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
}

.generating-indicator {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px;
}

.generating-icon {
  font-size: 32px;
  animation: none;
}

.generating-icon.spinning {
  animation: pulse 1.5s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.1); opacity: 0.8; }
}

.generating-text {
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 14px;
  font-weight: 500;
}

.generating-progress {
  color: var(--canvas-accent-audio, #a855f7);
  font-size: 12px;
  font-family: monospace;
}

.streaming-preview {
  margin-top: 8px;
  width: 100%;
}

.streaming-audio {
  width: 100%;
  height: 32px;
  border-radius: 8px;
}

/* ========== 音频输出预览 ========== */
.audio-output-wrapper {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  padding: 13px 14px 14px;
  border: 1px solid #989898;
  border-radius: 20px;
  background: #242424;
  box-shadow: none;
  transition: border-color 0.3s ease, box-shadow 0.3s ease;
}

.audio-node.selected .audio-output-wrapper {
  border-color: #d0d0d0;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12);
}

/* 音量指示器 */
.volume-indicator {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: rgba(0, 0, 0, 0.95);
  border-radius: 8px;
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  z-index: 100;
  pointer-events: none;
  animation: fadeIn 0.15s ease;
}

.volume-indicator svg {
  opacity: 0.9;
}

.volume-value {
  min-width: 36px;
  text-align: center;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translate(-50%, -50%) scale(0.9); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}

/* 音频可视化 */
.audio-visual {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 172px;
  overflow: hidden;
  border-radius: 13px;
  background: #373737;
  cursor: pointer;
}

.audio-wave {
  display: flex;
  width: calc(100% - 34px);
  gap: clamp(3px, 0.7vw, 6px);
  align-items: center;
  justify-content: center;
  height: 90px;
}

.audio-wave span {
  width: 3px;
  max-width: 3px;
  flex: 1 1 3px;
  background: #f2f2f2;
  border-radius: 4px;
  transition: transform 0.2s ease;
}

.audio-wave span:nth-child(7n + 1) { height: 26px; }
.audio-wave span:nth-child(7n + 2) { height: 58px; }
.audio-wave span:nth-child(7n + 3) { height: 38px; }
.audio-wave span:nth-child(7n + 4) { height: 72px; }
.audio-wave span:nth-child(7n + 5) { height: 52px; }
.audio-wave span:nth-child(7n + 6) { height: 44px; }
.audio-wave span:nth-child(7n) { height: 32px; }

.audio-wave span:nth-child(11n + 3),
.audio-wave span:nth-child(13n + 5) {
  height: 14px;
}

.audio-wave span.active {
  animation: wave 0.5s ease-in-out infinite alternate;
}

.audio-wave span:nth-child(3n).active { animation-delay: 0.12s; }
.audio-wave span:nth-child(3n + 1).active { animation-delay: 0.24s; }

@keyframes wave {
  from { transform: scaleY(0.72); }
  to { transform: scaleY(1.08); }
}

.audio-playhead {
  position: absolute;
  top: 6px;
  bottom: 6px;
  width: 4px;
  border-radius: 4px;
  background: #ff4b4b;
  box-shadow: 0 0 8px rgba(255, 75, 75, 0.45);
  transform: translateX(-2px);
  transition: left 0.1s linear;
}

/* 播放控制 */
.audio-controls {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: 56px;
  padding: 7px 2px 0;
}

.play-btn {
  grid-column: 2;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #272727;
  border: 1px solid #4d4d4d;
  border-radius: 50%;
  color: #f5f5f5;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.play-btn:hover {
  background: #333333;
  border-color: #777777;
  transform: scale(1.04);
}

.time-display {
  grid-column: 1;
  font-size: 17px;
  color: #d1d1d1;
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.audio-controls-spacer {
  grid-column: 3;
}

.save-designed-voice-btn {
  width: 100%;
  margin-top: 10px;
  padding: 9px 12px;
  color: #202020;
  font-size: 12px;
  font-weight: 600;
  background: #fff;
  border: 0;
  border-radius: 999px;
  cursor: pointer;
}

.save-designed-voice-btn:disabled {
  cursor: wait;
  color: #aaa;
  background: #555;
}

.designed-voice-saved {
  margin: 10px 0 0;
  color: #7de4a5;
  font-size: 12px;
  text-align: center;
}

/* 拖拽覆盖层 */
.drag-overlay {
  position: absolute;
  inset: 0;
  background: rgba(168, 85, 247, 0.2);
  border-radius: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 100;
}

.drag-hint {
  padding: 12px 24px;
  background: rgba(168, 85, 247, 0.9);
  border-radius: 10px;
  color: #fff;
  font-size: 14px;
  font-weight: 500;
}

/* 端口样式 - 位置与+按钮对齐（但视觉隐藏） */
.node-handle {
  width: 1px;
  height: 1px;
  background: transparent;
  border: none;
  opacity: 0;
  pointer-events: none;
}

.node-handle-hidden {
  opacity: 0 !important;
  pointer-events: none;
}

/* 调整 Handle 位置与 + 按钮中心对齐 */
:deep(.vue-flow__handle.target) {
  left: -34.5px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
}

:deep(.vue-flow__handle.source) {
  right: -34.5px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
}

:deep(.vue-flow__handle.node-handle) {
  width: 1px !important;
  height: 1px !important;
  min-width: 1px !important;
  min-height: 1px !important;
  border: none !important;
}

/* 添加按钮 */
.node-add-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.25);
  color: rgba(255, 255, 255, 0.5);
  font-size: 22px;
  font-weight: 300;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.2s ease, background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
  z-index: 10;
}

.node-wrapper:hover .node-add-btn,
.audio-node.selected .node-add-btn {
  opacity: 1;
}

.node-add-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.4);
  color: rgba(255, 255, 255, 0.9);
  transform: translateY(-50%) scale(1.1);
}

.node-add-btn-left {
  left: -52px;
}

.node-add-btn-right {
  right: -52px;
}

/* Resize Handles */
.resize-handle {
  position: absolute;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 20;
}

.node-card:hover .resize-handle {
  opacity: 1;
}

.resize-handle-right {
  right: -2px;
  top: 0;
  width: 4px;
  height: 100%;
  cursor: ew-resize;
}

.resize-handle-right:hover {
  background: var(--canvas-accent-audio, #a855f7);
}

.resize-handle-bottom {
  bottom: -2px;
  left: 0;
  width: 100%;
  height: 4px;
  cursor: ns-resize;
}

.resize-handle-bottom:hover {
  background: var(--canvas-accent-audio, #a855f7);
}

.resize-handle-corner {
  right: 0;
  bottom: 0;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
  background: var(--canvas-accent-audio, #a855f7);
  border-radius: 2px;
}

/* 隐藏的文件输入 */
.hidden-file-input {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  opacity: 0;
  overflow: hidden;
  z-index: -1;
}

/* ========== 底部配置面板 - 黑白现代风格 ========== */
.config-panel {
  position: absolute;
  top: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  width: min(max(100%, 780px), 90vw);
  min-width: 0;
  max-width: 90vw;
  background: var(--canvas-bg-elevated, #1e1e1e);
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
  overflow: visible;
  z-index: 1000;
  pointer-events: auto;
}

.config-panel-expanded {
  position: fixed;
  top: 50%;
  left: 50%;
  width: 70vw;
  min-width: 70vw;
  max-width: calc(100vw - 32px);
  height: 70vh;
  max-height: calc(100vh - 32px);
  transform: translate(-50%, -50%) scale(var(--config-panel-scale, 1));
  transform-origin: center center;
  overflow-y: auto;
  overscroll-behavior: contain;
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.42);
  z-index: 5000;
}

.config-expand-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--canvas-text-secondary, #a0a0a0);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  z-index: 5;
}

.config-expand-btn:hover {
  background: rgba(59, 130, 246, 0.16);
  border-color: rgba(59, 130, 246, 0.45);
  color: var(--canvas-text-primary, #ffffff);
}

.config-panel-expanded .config-expand-btn {
  background: rgba(59, 130, 246, 0.18);
  border-color: rgba(59, 130, 246, 0.5);
  color: var(--canvas-text-primary, #ffffff);
}

.config-panel-expanded .prompt-area {
  padding-right: 56px;
}

.config-panel-expanded .prompt-textarea:not(textarea) {
  min-height: 320px;
  max-height: calc(70vh - 220px);
}

/* ===== 音乐生成面板 ===== */
.music-gen-panel {
  display: flex;
  flex-direction: column;
}

/* 参考音频区：与视频节点的参考素材区保持相同的信息层级 */
.audio-reference-section {
  padding: 14px 20px 16px;
}

.audio-reference-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}

.audio-reference-label {
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.32);
  color: #d4d4d4;
  font-size: 12px;
}

.audio-reference-hint {
  color: #666666;
  font-size: 12px;
}

.audio-reference-list {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 10px;
}

.audio-reference-item,
.audio-reference-add {
  width: 60px;
  height: 60px;
  min-height: 60px;
  border: 1px dashed #3a3a3a;
  border-radius: 8px;
  background: transparent;
}

.audio-reference-item {
  position: relative;
  padding: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-style: solid;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.3), rgba(168, 85, 247, 0.1));
  color: rgba(200, 180, 255, 0.95);
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}

.audio-reference-item:hover {
  transform: scale(1.08);
  border-color: #7c3aed;
  box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.3);
  z-index: 2;
}

.audio-reference-icon {
  font-size: 22px;
  line-height: 1;
  color: rgba(192, 132, 252, 0.95);
}

.audio-reference-tag {
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  padding: 2px 5px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.65);
  color: #f9fafb;
  font-size: 9px;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.audio-reference-remove {
  position: absolute;
  top: -7px;
  right: -7px;
  display: flex;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: #ffffff;
  background: #ef4444;
  border: 2px solid #1e1e1e;
  border-radius: 50%;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
  transform: scale(0.8);
  transition: opacity 0.15s ease, transform 0.15s ease, background-color 0.15s ease;
}

.audio-reference-item:hover .audio-reference-remove,
.audio-reference-remove:focus-visible {
  opacity: 1;
  transform: scale(1);
}

.audio-reference-remove:hover {
  background: #dc2626;
}

.audio-reference-add-icon {
  font-size: 20px;
  line-height: 1;
}

.audio-reference-add {
  font-size: 11px;
}

.audio-reference-add {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #858585;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.audio-reference-add:hover {
  border-color: #5a5a5a;
  background: rgba(255, 255, 255, 0.04);
  color: #ffffff;
}

/* 提示词输入区域 */
.prompt-area {
  position: relative;
  padding: 12px;
  border-top: 1px solid var(--canvas-border-subtle, #2a2a2a);
  border-bottom: 1px solid var(--canvas-border-subtle, #2a2a2a);
}

.speech-tone-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 14px 20px 0;
}

.minimax-speech-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}

.speech-tool {
  position: relative;
  display: flex;
}

.speech-tone-trigger {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  min-height: 28px;
  padding: 4px 9px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 12px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  cursor: pointer;
}

.speech-tone-trigger:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.22);
}

.speech-tone-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 20;
  width: min(360px, calc(100vw - 48px));
  padding: 10px;
  background: #292929;
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-radius: 10px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.4);
}

.speech-tone-group + .speech-tone-group {
  margin-top: 10px;
}

.speech-tone-group-label {
  margin-bottom: 6px;
  color: rgba(255, 255, 255, 0.48);
  font-size: 11px;
  line-height: 1;
}

.speech-tone-options {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.speech-tone-options button {
  min-height: 27px;
  padding: 4px 8px;
  color: rgba(255, 255, 255, 0.78);
  font-size: 12px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}

.speech-tone-options button:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.14);
  border-color: rgba(255, 255, 255, 0.12);
}

.speech-pause-custom {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.speech-pause-custom input {
  box-sizing: border-box;
  width: 98px;
  min-height: 27px;
  padding: 4px 8px;
  color: rgba(255, 255, 255, 0.78);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid transparent;
  border-radius: 5px;
  outline: none;
  appearance: textfield;
}

.speech-pause-custom input::-webkit-inner-spin-button,
.speech-pause-custom input::-webkit-outer-spin-button {
  margin: 0;
  appearance: none;
}

.speech-pause-custom input::placeholder,
.speech-pause-custom span {
  color: rgba(255, 255, 255, 0.48);
}

.speech-pause-custom span {
  font-size: 12px;
  line-height: 1;
}

.speech-pause-custom input:focus {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.22);
}

.speech-pause-custom button {
  min-height: 27px;
  padding: 4px 8px;
  color: rgba(255, 255, 255, 0.78);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}

.speech-pause-custom button:hover:not(:disabled) {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.14);
  border-color: rgba(255, 255, 255, 0.12);
}

.speech-pause-custom button:disabled {
  color: rgba(255, 255, 255, 0.32);
  background: rgba(255, 255, 255, 0.03);
  cursor: not-allowed;
}

.prompt-textarea {
  position: relative;
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 63px;
  max-height: min(50vh, 420px);
  padding: 8px 10px;
  background: transparent;
  border: none;
  color: var(--canvas-text-primary, #fff);
  font-size: 14px;
  font-family: inherit;
  line-height: 1.5;
  resize: vertical;
  outline: none;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: break-word;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
  transition: height 0.15s ease;
}

.prompt-textarea.is-empty:empty::before {
  content: attr(data-placeholder);
  position: absolute;
  top: 8px;
  left: 10px;
  right: 10px;
  color: var(--canvas-text-placeholder);
  pointer-events: none;
  white-space: pre-wrap;
}

.voice-description-area { border-bottom: none; }
.voice-description-area .prompt-textarea::placeholder {
  color: var(--canvas-text-placeholder);
  opacity: 1;
}

.speech-mode-example {
  box-sizing: border-box;
  min-height: 63px;
  margin: 0;
  padding: 8px 10px;
  color: var(--canvas-text-placeholder);
  font-size: 14px;
  line-height: 1.5;
}

/* 提示词框滚动条样式 - 黑白灰风格 */
.prompt-textarea::-webkit-scrollbar {
  width: 6px;
}

.prompt-textarea::-webkit-scrollbar-track {
  background: rgba(60, 60, 60, 0.3);
  border-radius: 3px;
}

.prompt-textarea::-webkit-scrollbar-thumb {
  background: rgba(150, 150, 150, 0.6);
  border-radius: 3px;
  transition: background 0.2s;
}

.prompt-textarea::-webkit-scrollbar-thumb:hover {
  background: rgba(180, 180, 180, 0.8);
}

.prompt-textarea::-webkit-scrollbar-thumb:active {
  background: rgba(200, 200, 200, 0.9);
}

/* Firefox 滚动条样式 */
.prompt-textarea {
  scrollbar-width: thin;
  scrollbar-color: rgba(150, 150, 150, 0.6) rgba(60, 60, 60, 0.3);
}

/* 控制栏 */
.control-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  min-height: 48px;
  border-top: 1px solid var(--canvas-border-subtle, #2a2a2a);
}

.audio-send-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-inline-start: auto;
}

.speech-timestamp-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 5px 8px;
  flex-shrink: 0;
  border: 1px solid var(--canvas-border-default);
  border-radius: 7px;
  color: var(--canvas-text-primary);
  background: var(--canvas-bg-elevated);
  font: 13px/1.45 system-ui, sans-serif;
  cursor: pointer;
  white-space: nowrap;
}

.speech-timestamp-button:hover:not(:disabled) {
  border-color: var(--canvas-border-active);
}

.speech-timestamp-button:focus-visible {
  outline: 2px solid var(--canvas-text-primary);
  outline-offset: 1px;
}

.speech-timestamp-button:disabled {
  opacity: .45;
  cursor: not-allowed;
}

/* 模型选择器 */
.model-selector {
  position: relative;
  flex: 0 1 150px;
  min-width: 0;
  max-width: 150px;
}

.voice-style-selector {
  position: relative;
  z-index: 110;
  flex-shrink: 0;
}

.voice-style-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 6px 10px;
  color: rgba(255, 255, 255, 0.92);
  background: #252525;
  border: 1px solid transparent;
  border-radius: 8px;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease;
}

.voice-style-trigger:hover {
  background: #2a2a2a;
  border-color: rgba(255, 255, 255, 0.08);
}

.voice-preset-trigger {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 34px;
  max-width: 180px;
  padding: 6px 10px;
  overflow: hidden;
  color: rgba(255, 255, 255, 0.92);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: #252525;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
}

.voice-preset-trigger:hover { background: #2a2a2a; border-color: rgba(255, 255, 255, 0.08); }
.voice-preset-icon { color: #c084fc; }.voice-preset-arrow { margin-left: auto; color: rgba(255, 255, 255, .48); font-size: 10px; }

.voice-style-trigger-arrow {
  color: rgba(255, 255, 255, 0.52);
  font-size: 11px;
  line-height: 1;
  transform: rotate(180deg);
  transition: transform 0.18s ease;
}

.voice-style-trigger-arrow.arrow-up {
  transform: rotate(0deg);
}

.voice-style-dropdown-panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: min(760px, calc(100vw - 32px));
  max-height: min(560px, calc(100vh - 32px));
  padding: 14px;
  overflow-y: auto;
  background: #252525;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 14px;
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.03);
  z-index: 1100;
}

.voice-style-dropdown-panel.dropdown-up {
  top: auto;
  bottom: calc(100% + 8px);
}

.voice-style-dropdown-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 12px;
  color: rgba(255, 255, 255, 0.42);
  font-size: 11px;
  font-weight: 600;
}

.saved-voice-style-section {
  padding: 10px;
  margin-top: 10px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 10px;
}

.saved-voice-style-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: rgba(255, 255, 255, 0.75);
  font-size: 12px;
  font-weight: 600;
}

.saved-voice-style-heading small,
.saved-voice-style-limit {
  color: rgba(255, 255, 255, 0.42);
  font-size: 11px;
}

.saved-voice-style-save-row {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.saved-voice-style-save-row input {
  min-width: 0;
  flex: 1;
  height: 32px;
  padding: 0 9px;
  color: #ffffff;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  outline: none;
}

.saved-voice-style-save-row input:focus {
  border-color: rgba(255, 255, 255, 0.35);
}

.saved-voice-style-save-row button {
  padding: 0 10px;
  color: rgba(255, 255, 255, 0.88);
  font-size: 12px;
  background: rgba(255, 255, 255, 0.12);
  border: 0;
  border-radius: 7px;
  cursor: pointer;
}

.saved-voice-style-save-row button:hover:not(:disabled) {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.2);
}

.saved-voice-style-save-row button:disabled {
  color: rgba(255, 255, 255, 0.26);
  cursor: default;
}

.saved-voice-style-limit {
  margin: 6px 0 0;
}

.saved-voice-style-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.saved-voice-style-item {
  display: flex;
  align-items: center;
  max-width: 100%;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 7px;
}

.saved-voice-style-apply,
.saved-voice-style-remove {
  color: rgba(255, 255, 255, 0.7);
  background: transparent;
  border: 0;
  cursor: pointer;
}

.saved-voice-style-apply {
  max-width: 180px;
  padding: 6px 5px 6px 9px;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.saved-voice-style-remove {
  padding: 4px 8px 4px 5px;
  color: rgba(255, 255, 255, 0.42);
  font-size: 16px;
  line-height: 1;
}

.saved-voice-style-item:hover .saved-voice-style-apply {
  color: #ffffff;
}

.saved-voice-style-remove:hover {
  color: #ffffff;
}

.voice-style-reset-all,
.voice-style-reset {
  padding: 3px 6px;
  color: rgba(255, 255, 255, 0.55);
  font-size: 11px;
  line-height: 1.2;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.voice-style-reset-all:hover,
.voice-style-reset:hover:not(:disabled) {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
}

.voice-style-reset:disabled {
  color: rgba(255, 255, 255, 0.22);
  cursor: default;
}

.voice-style-flat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.voice-style-flat-section {
  min-width: 0;
  padding: 10px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 10px;
}

.voice-style-flat-heading {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  color: rgba(255, 255, 255, 0.75);
  font-size: 12px;
  font-weight: 600;
}

.voice-style-flat-heading .voice-style-reset {
  margin-left: auto;
}

.voice-style-field-trigger {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 34px;
  padding: 6px 9px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 12px;
  text-align: left;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  cursor: pointer;
}

.voice-style-field-trigger:hover {
  border-color: rgba(255, 255, 255, 0.35);
}

.voice-style-field-arrow {
  flex-shrink: 0;
  margin-left: auto;
  color: rgba(255, 255, 255, 0.52);
  font-size: 11px;
  line-height: 1;
  transform: rotate(180deg);
  transition: transform 0.18s ease;
}

.voice-style-field-arrow.arrow-up {
  transform: rotate(0deg);
}

.voice-style-flat-section {
  position: relative;
}

.voice-style-field-dropdown {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: 0;
  max-height: 260px;
  padding: 8px;
  overflow-y: auto;
  background: #252525;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.45);
  z-index: 10;
}

.voice-style-field-dropdown.dropdown-up {
  top: auto;
  bottom: calc(100% + 6px);
}

.voice-style-field-dropdown-title {
  grid-column: 1 / -1;
  padding: 4px 6px 7px;
  color: rgba(255, 255, 255, 0.42);
  font-size: 11px;
  font-weight: 600;
}

.voice-style-field-dropdown-item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 32px;
  padding: 6px 8px;
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.voice-style-field-dropdown-item:hover,
.voice-style-field-dropdown-item.active {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.14);
}

.voice-style-custom-input {
  display: grid;
  gap: 6px;
  padding: 10px 8px 4px;
  color: rgba(255, 255, 255, 0.58);
  font-size: 12px;
}

.voice-style-custom-input > span {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.voice-style-custom-input textarea {
  width: 100%;
  min-height: 104px;
  padding: 8px 10px;
  color: #ffffff;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  outline: none;
  resize: vertical;
}

.voice-style-custom-input textarea:focus {
  border-color: rgba(255, 255, 255, 0.35);
}

.voice-style-custom-input textarea::placeholder {
  color: rgba(255, 255, 255, 0.32);
}

.model-trigger {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-height: 32px;
  padding: 4px 8px;
  background: var(--canvas-bg-tertiary);
  border: 1px solid var(--canvas-border-default);
  border-radius: 6px;
  color: var(--canvas-text-primary);
  cursor: pointer;
  transition: background-color .2s ease, border-color .2s ease;
}

.model-trigger:hover:not(:disabled) {
  background: var(--canvas-bg-elevated);
  border-color: var(--canvas-border-active);
}

.model-trigger:focus-visible {
  outline: 2px solid var(--canvas-text-primary);
  outline-offset: 1px;
}

.model-trigger:disabled {
  opacity: .5;
  cursor: not-allowed;
}

.model-icon {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--canvas-text-secondary);
  filter: grayscale(1);
}

.model-name {
  min-width: 0;
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-arrow {
  flex-shrink: 0;
  margin-inline-start: auto;
  color: var(--canvas-text-secondary);
  transition: transform 0.2s;
}

.model-arrow.rotate {
  transform: rotate(180deg);
}

/* 模型下拉列表 */
.model-dropdown-list {
  position: absolute;
  left: 0;
  min-width: 260px;
  max-width: min(420px, calc(100vw - 32px));
  background: linear-gradient(135deg, rgba(18, 18, 22, 0.95), rgba(28, 28, 35, 0.92));
  backdrop-filter: blur(20px) saturate(1.2);
  -webkit-backdrop-filter: blur(20px) saturate(1.2);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  z-index: 9999;
  max-height: 300px;
  overflow-y: auto;
}

/* 向上弹出（默认） */
.model-dropdown-list.dropdown-up {
  bottom: calc(100% + 8px);
  top: auto;
}

/* 向下弹出 */
.model-dropdown-list.dropdown-down {
  top: calc(100% + 8px);
  bottom: auto;
}

.model-dropdown-list.audio-vendor-layout {
  display: flex;
  width: min(560px, calc(100vw - 32px));
  min-width: min(560px, calc(100vw - 32px));
  max-height: 360px;
  padding: 0;
  overflow: hidden;
}

.audio-group-column {
  width: 88px;
  flex-shrink: 0;
  overflow-y: auto;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  background: linear-gradient(180deg, rgba(22, 22, 28, 0.6), rgba(15, 15, 20, 0.8));
}

.audio-group-item {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.03);
  border-right: 2px solid transparent;
  background: transparent;
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
}

.audio-group-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.audio-group-item.active {
  border-right-color: rgba(139, 92, 246, 0.6);
  background: linear-gradient(135deg, rgba(139, 92, 246, 0.15), rgba(139, 92, 246, 0.08));
  color: rgba(200, 180, 255, 0.9);
}

.audio-group-logo {
  display: flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 10px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  color: rgba(255, 255, 255, 0.75);
  font-size: 14px;
  font-weight: 700;
}

.audio-group-name {
  max-width: 72px;
  font-size: 10px;
  line-height: 1.2;
  text-align: center;
  word-break: break-all;
}

.audio-model-column {
  min-width: 0;
  flex: 1;
  overflow-y: auto;
}

.model-option {
  display: flex;
  align-items: center;
  padding: 12px 14px;
  margin-bottom: 0;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.model-option:last-child {
  margin-bottom: 0;
  border-bottom: 0;
}

.model-option:hover {
  background: rgba(255, 255, 255, 0.05);
  border-bottom-color: rgba(255, 255, 255, 0.08);
}

.model-option.active {
  background: rgba(255, 255, 255, 0.07);
  border-bottom-color: rgba(255, 255, 255, 0.1);
  box-shadow: none;
}

.model-item-main {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  width: 100%;
}

.model-item-icon {
  width: 42px;
  height: 42px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.78);
  font-size: 18px;
  font-weight: 700;
  filter: grayscale(1);
}

.model-item-content {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}

.model-item-meta {
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  margin-left: 8px;
}

.option-name {
  font-size: 16px;
  font-weight: 700;
  color: #ffffff;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-desc {
  font-size: 13px;
  color: #888888;
  line-height: 1.4;
}

.model-audio-stats {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  min-width: 36px;
}

.signal-percent {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.1;
  color: #22c55e;
}

.model-duration-text {
  font-size: 10px;
  line-height: 1.1;
  color: #9ca3af;
  text-align: right;
}

/* 字数统计 */
.char-count {
  font-size: 13px;
  color: #666666;
  white-space: nowrap;
}

/* 积分徽章 */
.points-badge {
  display: flex;
  align-items: center;
  padding: 6px 12px;
  background: #252525;
  border-radius: 20px;
}

.points-value {
  font-size: 13px;
  color: #ffffff;
  white-space: nowrap;
}

/* 生成按钮 - 蓝色风格，与 ImageNode 一致 */
.gen-btn {
  width: 36px;
  height: 36px;
  background: var(--canvas-accent-primary, #3b82f6);
  border: none;
  border-radius: 50%;
  color: #ffffff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
  flex-shrink: 0;
}

.gen-btn:hover:not(:disabled) {
  transform: scale(1.05);
  box-shadow: 0 0 16px rgba(59, 130, 246, 0.5);
}

.gen-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.loading-dots {
  font-size: 16px;
  font-weight: bold;
}

/* 展开/收起按钮 */
.collapse-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 12px;
  background: transparent;
  border: none;
  border-top: 1px solid #252525;
  color: #888888;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.collapse-trigger:hover {
  background: rgba(255, 255, 255, 0.02);
  color: #ffffff;
}

.collapse-icon {
  font-size: 12px;
  transition: transform 0.2s;
}

.collapse-icon.expanded {
  transform: rotate(180deg);
}

/* 高级选项 */
.advanced-options {
  padding: 16px 20px 20px;
  border-top: 1px solid #252525;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.option-row.vertical {
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.option-label {
  font-size: 14px;
  color: #888888;
}

.option-hint {
  color: #ffffff;
}

.option-input {
  width: 100%;
  padding: 10px 12px;
  background: #252525;
  border: 1px solid #333333;
  border-radius: 8px;
  color: #ffffff;
  font-size: 14px;
  outline: none;
  transition: border-color 0.2s;
}

.option-input:focus {
  border-color: #555555;
}

.option-input::placeholder {
  color: #555555;
}

/* 开关 */
.toggle-switch {
  position: relative;
  width: 44px;
  height: 24px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: #333333;
  border-radius: 24px;
  transition: background 0.2s;
}

.toggle-slider::before {
  content: '';
  position: absolute;
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 3px;
  background: #888888;
  border-radius: 50%;
  transition: transform 0.2s ease, background-color 0.2s ease;
}

.toggle-switch input:checked + .toggle-slider {
  background: #ffffff;
}

.toggle-switch input:checked + .toggle-slider::before {
  transform: translateX(20px);
  background: #000000;
}

/* 模式切换 */
.mode-tabs {
  display: flex;
  gap: 4px;
  background: #252525;
  padding: 4px;
  border-radius: 8px;
}

.mode-tab {
  padding: 6px 16px;
  background: transparent;
  border: none;
  border-radius: 6px;
  color: #888888;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.mode-tab:hover {
  color: #ffffff;
}

.mode-tab.active {
  background: #333333;
  color: #ffffff;
}

/* 下拉动画 */
.slide-down-enter-active,
.slide-down-leave-active {
  transition: all 0.3s ease;
  transform-origin: top;
}

.slide-down-enter-from,
.slide-down-leave-to {
  opacity: 0;
  max-height: 0;
  transform: scaleY(0.9);
}

.slide-down-enter-to,
.slide-down-leave-from {
  opacity: 1;
  max-height: 500px;
  transform: scaleY(1);
}

/* 模型下拉框淡入动画 */
.dropdown-fade-enter-active,
.dropdown-fade-leave-active {
  transition: all 0.2s ease;
}

.dropdown-fade-enter-from,
.dropdown-fade-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

/* 滚动条样式 */
.model-dropdown-list::-webkit-scrollbar {
  width: 6px;
}

.model-dropdown-list::-webkit-scrollbar-track {
  background: transparent;
}

.model-dropdown-list::-webkit-scrollbar-thumb {
  background: #444444;
  border-radius: 3px;
}

.advanced-options::-webkit-scrollbar {
  width: 6px;
}

.advanced-options::-webkit-scrollbar-track {
  background: transparent;
}

.advanced-options::-webkit-scrollbar-thumb {
  background: #333333;
  border-radius: 3px;
}
</style>

<!-- 白昼模式样式（非 scoped） -->
<style>
/* ========================================
   AudioNode 白昼模式样式适配
   ======================================== */

/* 配置面板 - 白昼模式 */
:root.canvas-theme-light .audio-node .config-panel {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.12) !important;
}

:root.canvas-theme-light .config-panel-expanded {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.18) !important;
}

:root.canvas-theme-light .audio-config-panel {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.12) !important;
}

:root.canvas-theme-light .audio-config-panel.config-panel-expanded {
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.18) !important;
}

:root.canvas-theme-light .audio-config-panel .config-expand-btn {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(0, 0, 0, 0.12);
  color: #57534e;
}

:root.canvas-theme-light .audio-config-panel .config-expand-btn:hover {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.25);
  color: #2563eb;
}

:root.canvas-theme-light .config-panel-expanded .config-expand-btn {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.25);
  color: #2563eb;
}

/* 音乐生成面板 */
:root.canvas-theme-light .audio-node .music-gen-panel {
  background: rgba(255, 255, 255, 0.98);
}

:root.canvas-theme-light .audio-config-panel .music-gen-panel {
  background: rgba(255, 255, 255, 0.98);
}

/* 提示词输入区域 */
:root.canvas-theme-light .audio-node .prompt-area {
  background: transparent;
}

:root.canvas-theme-light .audio-config-panel .prompt-area {
  background: transparent;
  border-top-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .audio-config-panel .audio-reference-label {
  background: rgba(0, 0, 0, 0.05);
  color: #57534e;
}

:root.canvas-theme-light .audio-config-panel .audio-reference-hint,
:root.canvas-theme-light .audio-config-panel .audio-reference-add {
  color: #78716c;
}

:root.canvas-theme-light .audio-config-panel .audio-reference-item,
:root.canvas-theme-light .audio-config-panel .audio-reference-add {
  border-color: rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .audio-config-panel .audio-reference-remove {
  border-color: #ffffff;
}

:root.canvas-theme-light .audio-config-panel .audio-reference-add:hover {
  background: rgba(0, 0, 0, 0.03);
  color: #1c1917;
}

:root.canvas-theme-light .audio-config-panel .speech-tone-trigger {
  color: #57534e;
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-config-panel .speech-tone-trigger:hover {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.09);
  border-color: rgba(0, 0, 0, 0.14);
}

:root.canvas-theme-light .audio-config-panel .speech-tone-menu {
  background: #f5f5f4;
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.16);
}

:root.canvas-theme-light .audio-config-panel .speech-tone-group-label {
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .audio-config-panel .speech-tone-options button {
  color: #57534e;
  background: rgba(0, 0, 0, 0.035);
}

:root.canvas-theme-light .audio-config-panel .speech-tone-options button:hover {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.09);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-config-panel .speech-pause-custom {
  border-top-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-config-panel .speech-pause-custom input,
:root.canvas-theme-light .audio-config-panel .speech-pause-custom button {
  color: #57534e;
  background: rgba(0, 0, 0, 0.035);
}

:root.canvas-theme-light .audio-config-panel .speech-pause-custom input::placeholder,
:root.canvas-theme-light .audio-config-panel .speech-pause-custom span {
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .audio-config-panel .speech-pause-custom input:focus,
:root.canvas-theme-light .audio-config-panel .speech-pause-custom button:hover:not(:disabled) {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.09);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .prompt-textarea {
  background: transparent;
  color: #1c1917;
}

:root.canvas-theme-light .audio-config-panel .prompt-textarea {
  background: transparent;
  color: #1c1917;
  scrollbar-color: rgba(0, 0, 0, 0.16) rgba(0, 0, 0, 0.03);
}

:root.canvas-theme-light .audio-config-panel.config-panel-expanded .voice-description-area .prompt-textarea::placeholder,
:root.canvas-theme-light .audio-config-panel.config-panel-expanded .prompt-textarea.is-empty:empty::before,
:root.canvas-theme-light .audio-config-panel.config-panel-expanded .speech-mode-example {
  color: #78716c;
}

:root.canvas-theme-light .audio-node .voice-style-trigger {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-node .voice-style-trigger:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-node .voice-preset-trigger {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-node .voice-preset-trigger:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-node .voice-preset-arrow { color: rgba(0, 0, 0, .42); }

    :root.canvas-theme-light .audio-node .voice-style-trigger-arrow {
      color: rgba(0, 0, 0, 0.42);
    }

:root.canvas-theme-light .audio-node .voice-style-dropdown-panel {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .audio-node .voice-style-dropdown-title {
  color: rgba(0, 0, 0, 0.42);
}

:root.canvas-theme-light .audio-node .voice-style-flat-section {
  background: rgba(0, 0, 0, 0.025);
  border-color: rgba(0, 0, 0, 0.08);
}

    :root.canvas-theme-light .audio-node .voice-style-flat-heading {
      color: rgba(0, 0, 0, 0.65);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-section {
      background: rgba(0, 0, 0, 0.025);
      border-color: rgba(0, 0, 0, 0.08);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-heading {
      color: rgba(0, 0, 0, 0.65);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-heading small,
    :root.canvas-theme-light .audio-node .saved-voice-style-limit {
      color: rgba(0, 0, 0, 0.42);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-save-row input {
      color: #1c1917;
      background: rgba(0, 0, 0, 0.03);
      border-color: rgba(0, 0, 0, 0.1);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-save-row button {
      color: #57534e;
      background: rgba(0, 0, 0, 0.07);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-item {
      background: rgba(0, 0, 0, 0.05);
    }

    :root.canvas-theme-light .audio-node .saved-voice-style-apply,
    :root.canvas-theme-light .audio-node .saved-voice-style-remove {
      color: rgba(0, 0, 0, 0.58);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-trigger {
      color: rgba(0, 0, 0, 0.58);
      background: rgba(0, 0, 0, 0.03);
      border-color: rgba(0, 0, 0, 0.1);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-trigger:hover {
      color: #1c1917;
      border-color: rgba(0, 0, 0, 0.24);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-dropdown {
      background: #f5f5f4;
      border-color: rgba(0, 0, 0, 0.1);
      box-shadow: 0 12px 26px rgba(0, 0, 0, 0.16);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-dropdown-title,
    :root.canvas-theme-light .audio-node .voice-style-field-arrow {
      color: rgba(0, 0, 0, 0.42);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-dropdown-item {
      color: rgba(0, 0, 0, 0.58);
    }

    :root.canvas-theme-light .audio-node .voice-style-field-dropdown-item:hover,
    :root.canvas-theme-light .audio-node .voice-style-field-dropdown-item.active {
      color: #1c1917;
      background: rgba(0, 0, 0, 0.1);
    }

    :root.canvas-theme-light .audio-node .voice-style-reset-all,
    :root.canvas-theme-light .audio-node .voice-style-reset {
      color: rgba(0, 0, 0, 0.48);
    }

    :root.canvas-theme-light .audio-node .voice-style-reset-all:hover,
    :root.canvas-theme-light .audio-node .voice-style-reset:hover:not(:disabled) {
      color: #1c1917;
      background: rgba(0, 0, 0, 0.07);
    }

    :root.canvas-theme-light .audio-node .voice-style-reset:disabled {
      color: rgba(0, 0, 0, 0.2);
    }

:root.canvas-theme-light .audio-node .voice-style-custom-input {
  color: rgba(0, 0, 0, 0.58);
}

:root.canvas-theme-light .audio-node .voice-style-custom-input textarea {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .voice-style-custom-input textarea::placeholder {
  color: rgba(0, 0, 0, 0.32);
}

/* 模型下拉列表 */
:root.canvas-theme-light .audio-node .model-dropdown-list {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .audio-config-panel .model-dropdown-list {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .audio-config-panel .audio-group-column {
  border-right-color: rgba(0, 0, 0, 0.06);
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .audio-config-panel .audio-group-item {
  color: #78716c;
  border-bottom-color: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-config-panel .audio-group-item:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-config-panel .audio-group-item.active {
  background: rgba(139, 92, 246, 0.1);
  color: #7c3aed;
}

:root.canvas-theme-light .audio-config-panel .audio-group-logo {
  border-color: rgba(0, 0, 0, 0.08);
  background: rgba(0, 0, 0, 0.04);
  color: #57534e;
}

:root.canvas-theme-light .audio-node .model-option {
  color: #1c1917;
}

:root.canvas-theme-light .audio-config-panel .model-option {
  color: #1c1917;
}

:root.canvas-theme-light .audio-node .model-option:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-config-panel .model-option:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-node .model-option.active {
  background: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .audio-config-panel .model-option.active {
  background: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .audio-node .model-item-icon {
  color: #57534e;
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-config-panel .model-item-icon {
  color: #57534e;
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .audio-node .option-name {
  color: #1c1917;
}

:root.canvas-theme-light .audio-config-panel .option-name {
  color: #1c1917;
}

:root.canvas-theme-light .audio-node .option-desc {
  color: #78716c;
}

:root.canvas-theme-light .audio-config-panel .option-desc {
  color: #78716c;
}

/* 字数统计 */
:root.canvas-theme-light .audio-node .char-count {
  color: #a8a29e;
}

/* 积分徽章 */
:root.canvas-theme-light .audio-node .points-badge {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-node .points-value {
  color: #1c1917;
}

/* 展开/收起按钮 */
:root.canvas-theme-light .audio-node .collapse-trigger {
  border-top-color: rgba(0, 0, 0, 0.06);
  color: #78716c;
}

:root.canvas-theme-light .audio-node .collapse-trigger:hover {
  background: rgba(0, 0, 0, 0.02);
  color: #1c1917;
}

/* 高级选项 */
:root.canvas-theme-light .audio-node .advanced-options {
  border-top-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .audio-node .option-label {
  color: #57534e;
}

:root.canvas-theme-light .audio-node .option-hint,
:root.canvas-theme-light .audio-config-panel .option-hint {
  color: #57534e;
}

:root.canvas-theme-light .audio-node .option-input {
  background: rgba(0, 0, 0, 0.02);
  border-color: rgba(0, 0, 0, 0.1);
  color: #1c1917;
}

:root.canvas-theme-light .audio-node .option-input:focus {
  border-color: #3b82f6;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
}

:root.canvas-theme-light .audio-node .option-input::placeholder {
  color: #a8a29e;
}

/* 开关 */
:root.canvas-theme-light .audio-node .toggle-slider {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .toggle-slider::before {
  background: #78716c;
}

:root.canvas-theme-light .audio-node .toggle-switch input:checked + .toggle-slider {
  background: #3b82f6;
}

:root.canvas-theme-light .audio-node .toggle-switch input:checked + .toggle-slider::before {
  background: #ffffff;
}

/* 模式切换 */
:root.canvas-theme-light .audio-node .mode-tabs {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .audio-node .mode-tab {
  color: #78716c;
}

:root.canvas-theme-light .audio-node .mode-tab:hover {
  color: #1c1917;
}

:root.canvas-theme-light .audio-node .mode-tab.active {
  background: rgba(59, 130, 246, 0.1);
  color: #3b82f6;
}

/* 工具栏 */
:root.canvas-theme-light .audio-node .audio-toolbar {
  background: rgba(255, 255, 255, 0.95);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .audio-toolbar .toolbar-btn {
  color: #57534e;
}

:root.canvas-theme-light .audio-node .audio-toolbar .toolbar-btn:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.05);
  color: #1c1917;
}

:root.canvas-theme-light .audio-node .audio-toolbar .toolbar-divider {
  background: rgba(0, 0, 0, 0.1);
}

/* 变速面板 */
:root.canvas-theme-light .audio-node .speed-editor {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .audio-node .speed-editor-cancel,
:root.canvas-theme-light .audio-node .speed-number {
  color: #57534e;
}

:root.canvas-theme-light .audio-node .speed-number {
  background: rgba(0, 0, 0, 0.08);
}

/* 节点标签 */
:root.canvas-theme-light .audio-node .node-label {
  color: #a855f7;
}

/* 滚动条 */
:root.canvas-theme-light .audio-node .model-dropdown-list::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .audio-node .model-dropdown-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .model-dropdown-list::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .audio-node .prompt-textarea::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .audio-config-panel .prompt-textarea::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .audio-node .prompt-textarea::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-config-panel .prompt-textarea::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .audio-node .prompt-textarea::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .audio-config-panel .prompt-textarea::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2);
}

/* ========== 音频播放器 - 白昼模式毛玻璃适配 ========== */
:root.canvas-theme-light .audio-node .audio-output-wrapper {
  background: linear-gradient(135deg, 
    rgba(255, 255, 255, 0.8) 0%,
    rgba(248, 250, 252, 0.85) 100%
  ) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
  box-shadow: 
    0 8px 32px rgba(0, 0, 0, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.9) !important;
}

:root.canvas-theme-light .audio-node.selected .audio-output-wrapper {
  border-color: rgba(168, 85, 247, 0.3) !important;
  box-shadow: 
    0 8px 32px rgba(0, 0, 0, 0.1),
    0 0 0 1px rgba(168, 85, 247, 0.2),
    0 0 30px rgba(168, 85, 247, 0.1),
    inset 0 1px 0 rgba(255, 255, 255, 0.95) !important;
}

/* 音频可视化 - 白昼模式 */
:root.canvas-theme-light .audio-node .audio-visual {
  background: linear-gradient(135deg, 
    rgba(168, 85, 247, 0.08) 0%,
    rgba(139, 92, 246, 0.05) 100%
  ) !important;
  border-color: rgba(168, 85, 247, 0.12) !important;
}

:root.canvas-theme-light .audio-node .audio-wave span {
  background: linear-gradient(180deg, #a855f7 0%, #c084fc 100%) !important;
}

/* 播放按钮 - 白昼模式 */
:root.canvas-theme-light .audio-node .play-btn {
  background: linear-gradient(135deg, 
    rgba(168, 85, 247, 0.95) 0%,
    rgba(147, 51, 234, 1) 100%
  ) !important;
  border-color: rgba(255, 255, 255, 0.2) !important;
  box-shadow: 
    0 4px 16px rgba(168, 85, 247, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.2) !important;
}

:root.canvas-theme-light .audio-node .play-btn:hover {
  box-shadow: 
    0 6px 24px rgba(168, 85, 247, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.25) !important;
}

/* 进度条 - 白昼模式 */
:root.canvas-theme-light .audio-node .progress-bar {
  background: linear-gradient(90deg, 
    rgba(0, 0, 0, 0.06) 0%,
    rgba(0, 0, 0, 0.08) 100%
  ) !important;
}

:root.canvas-theme-light .audio-node .progress-bar::before {
  border-color: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .audio-node .progress-fill {
  background: linear-gradient(90deg, 
    rgba(168, 85, 247, 0.95) 0%,
    rgba(192, 132, 252, 1) 100%
  ) !important;
  box-shadow: 0 0 8px rgba(168, 85, 247, 0.3) !important;
}

/* 时间显示 - 白昼模式 */
:root.canvas-theme-light .audio-node .time-display {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* 音频标题 - 白昼模式 */
:root.canvas-theme-light .audio-node .audio-title {
  color: rgba(0, 0, 0, 0.65) !important;
}

/* 音量指示器 - 白昼模式 */
:root.canvas-theme-light .audio-node .volume-indicator {
  background: rgba(255, 255, 255, 0.95) !important;
  color: #1c1917 !important;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12) !important;
  border: 1px solid rgba(0, 0, 0, 0.08) !important;
}
</style>

<style scoped src="../node-quick-actions.css"></style>
