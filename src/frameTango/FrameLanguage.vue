<script setup>
import { language, choose } from './language.js'
const chinese = '中文'
</script>

<template>
  <div class="ft-language" role="group" :aria-label="language === 'en' ? 'Language' : '界面语言'">
    <button type="button" lang="en" :aria-pressed="language === 'en'" @click="choose('en')">English</button>
    <button type="button" lang="zh-CN" :aria-pressed="language === 'zh-CN'" @click="choose('zh-CN')">{{ chinese }}</button>
  </div>
</template>

<style scoped>
.ft-language {
  display: inline-flex;
  align-items: center;
  flex: none;
  padding: 2px;
  border: 1px solid #71717a;
  border-radius: 12px;
  background: #202024;
  color: #e4e4e7;
}
.ft-language button {
  font: 600 13px/1.2 system-ui, sans-serif;
  color: inherit;
  min-height: 40px;
  min-width: 44px;
  padding: 0 10px;
  border-radius: 9px;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
}
.ft-language button:hover { background: #404046; }
.ft-language button[aria-pressed="true"] { color: #18181b; background: #fafafa; }
.ft-language button:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
@media (pointer: coarse) { .ft-language button { min-height: 44px; } }
</style>
