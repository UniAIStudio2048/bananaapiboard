<script>
import { Marked } from 'marked'

const markdown = new Marked({
  breaks: true,
  walkTokens(token) {
    // 有项目符号时，省去加粗标题前重复的装饰图标，不改原始消息和代码块。
    if (token.type !== 'list_item') return
    const [prefix, heading] = token.tokens[0]?.tokens || []
    if (heading?.type === 'strong' && prefix.type === 'text' && /^\p{Extended_Pictographic}\uFE0F?\s*$/u.test(prefix.text)) prefix.text = ''
  },
  renderer: {
    // 仅允许平台的结果组件加载媒体。模型返回的原始 HTML 作为文字显示。
    html: ({ text }) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    image: ({ text }) => text
  }
})
</script>

<script setup>
import { computed } from 'vue'
import DOMPurify from 'dompurify'

const props = defineProps({ text: String, plain: Boolean })
const html = computed(() => DOMPurify.sanitize(markdown.parse(props.text || ''), {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  ALLOWED_ATTR: ['href', 'start'],
  ALLOWED_URI_REGEXP: /^https?:\/\//i
}))
</script>

<template>
  <div v-if="plain" class="reply original-prompt">{{ text }}</div>
  <div v-else class="reply" v-html="html" />
</template>

<style scoped>
.reply { line-height: 1.75; overflow-wrap: anywhere; user-select: text; }
.original-prompt { white-space: pre-wrap; }
.reply :deep(:is(p, ul, ol, blockquote, pre, table, hr)) { margin: .65em 0; }
.reply :deep(:is(h1, h2, h3, h4, h5, h6)) { margin: 1em 0 .4em; font-size: 1.05em; }
.reply :deep(:is(strong, h1, h2, h3, h4, h5, h6)) { font-weight: 600; color: var(--canvas-chrome-strong); }
.reply :deep(ul) { list-style: disc; padding-left: 1.45em; }
.reply :deep(ol) { list-style: decimal; padding-left: 1.6em; }
.reply :deep(li) { margin: .18em 0; }
.reply :deep(li::marker) { color: var(--canvas-chrome-muted); }
.reply :deep(blockquote) { border-left: 2px solid var(--canvas-chrome-border); padding-left: 10px; }
.reply :deep(a) { text-decoration: underline; text-underline-offset: 3px; }
.reply :deep(code) { background: var(--canvas-chrome-hover); padding: 2px 4px; border-radius: 4px; font-size: .92em; }
.reply :deep(pre), .reply :deep(table) { display: block; overflow-x: auto; }
.reply :deep(pre) { padding: 10px; background: var(--canvas-chrome-hover); border-radius: 8px; }
.reply :deep(pre code) { padding: 0; }
.reply :deep(:is(th, td)) { padding: 5px 8px; border: 1px solid var(--canvas-chrome-border); }
.reply :deep(> :first-child) { margin-top: 0; }
.reply :deep(> :last-child) { margin-bottom: 0; }
</style>
