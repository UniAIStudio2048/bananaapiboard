import { fetchPrivateCanvasVideo } from '@/api/client'
import { streamVideo } from './streamVideo'
import { createCanvasVideo } from './canvasVideo'
import { createPrivateStream } from './privateStream'

export const canvasVideo = createCanvasVideo({
  base: import.meta.env.VITE_CANVAS_PRIVATE_MEDIA_BASE,
  session: () => localStorage.getItem('token'),
  stream: streamVideo,
  privateStream: createPrivateStream(async (url, token) => {
    const response = await fetch('/api/videos/private-playback', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4500),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ url })
    })
    return response.ok ? response.json() : null
  }),
  fetchVideo: fetchPrivateCanvasVideo
})
