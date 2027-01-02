import { fetchPrivateCanvasVideo } from '@/api/client'
import { streamVideo } from './streamVideo'
import { createCanvasVideo } from './canvasVideo'

export const canvasVideo = createCanvasVideo({
  base: import.meta.env.VITE_CANVAS_PRIVATE_MEDIA_BASE,
  session: () => localStorage.getItem('token'),
  stream: streamVideo,
  fetchVideo: fetchPrivateCanvasVideo
})
