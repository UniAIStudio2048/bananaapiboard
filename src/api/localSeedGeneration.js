export function isLocalSeedRequest(path, options, env = import.meta.env) {
  if (!env?.DEV || env.VITE_LOCAL_SEED_GENERATION !== '1') return false
  if (options.method === 'POST' && path === '/api/audio/generate') return ['seed-audio', 'qwen-tts'].includes(options.body?.model)
  if (options.method === 'GET' && path === '/api/audio/qwen-voices?model=qwen-tts') return true
  return options.method === 'GET' && options.seedAudio === true && /^\/api\/audio\/query\/[\w-]+$/.test(path)
}
