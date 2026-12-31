// One list drives both the public navigation and the build-time sitemap.
export const guides = [
  {
    slug: 'ai-infinite-canvas', scene: 'amber',
    en: ['Your first canvas', 'Pick a template and adjust the scene details. You can preview both prompts before signing in.',
      'Sign in, then choose “Create a canvas copy”. You get an image node connected to a video node in your personal space.',
      'Review the model and cost in each node. Generate the still first, then check the starting frame before running the video.'],
    zh: ['无限画布入门', '选择一套模板并修改场景细节。登录前也能预览两段提示词。',
      '登录后选择“创建画布副本”，个人空间会新增一张包含图像和视频节点的画布。',
      '检查各节点的模型和费用。先生成静帧，确认视频节点的起始画面后再生成视频。']
  },
  {
    slug: 'ai-4k-image', scene: 'botanical',
    en: ['High-resolution stills', 'Use a small test image to check the focal plane. In the botanical scene, start with the edge of the droplet.',
      'Check the image node for supported resolutions. Choose 4K only when the selected model offers it and review the credit estimate.',
      'Download the original image. Inspect the petal texture at full size and compare it with the preview.'],
    zh: ['高清图像与 4K', '先用小图确认对焦位置。植物微距可以从水滴边缘开始。',
      '查看图像节点的分辨率。仅在模型支持时选择 4K，并检查预估积分。',
      '下载原图，按原始尺寸检查花瓣纹理，与预览图对比。']
  },
  {
    slug: 'image-layer-separation', scene: 'paper',
    en: ['Separate a scene into layers', 'Start with the paper valley. Identify the nearest ridge, the river and the distant horizon.',
      'Duplicate the image prompt for each plane. Isolate one shape at a time while keeping the camera and light fixed.',
      'Compare the results side by side. Check the silhouettes against a contrasting background before compositing.'],
    zh: ['图像分层', '从纸艺山谷开始，辨认近景山脊、河流和远处的地平线。',
      '为各层分别复制图像提示词。保持机位和光线不变，每次只保留一个主体。',
      '并排对比结果。在反差明显的背景下检查轮廓，再合成画面。']
  },
  {
    slug: 'ai-product-image', scene: 'sneaker',
    en: ['Product photography', 'Describe the shoe in concrete terms. Specify the material, accent color and surface.',
      'If your model allows it, add an authorized reference image. Change only the lighting between variations.',
      'Check the stitching, logos and shape against the actual product. Correct discrepancies before publication.'],
    zh: ['商品图制作', '具体描述鞋面材质、点缀色和摆放表面。',
      '若模型支持，加入有权使用的参考图。对比不同版本时只调整光线。',
      '依照实物核对缝线、标识和形状，修正差异后再发布。']
  },
  {
    slug: 'ai-storyboard', scene: 'train',
    en: ['Plan a storyboard', 'Establish the train carriage with a wide view. Choose a consistent direction for the passing lights.',
      'Change the shot to a close-up while keeping the seat fabric and weather. Place each still beside the previous shot.',
      'Check that the lamp and window stay on the same side of the frame. Write one camera move per shot.'],
    zh: ['分镜设计', '先用全景交代车厢环境，确定窗外灯光移动的方向。',
      '保留座椅面料和天气，把景别改为特写，各张静帧按顺序排列。',
      '核对阅读灯和窗户在画面中的方位。每个镜头只设计一种运镜。']
  },
  {
    slug: 'ai-comic', scene: 'orbital',
    en: ['Motion comics', 'Write three beats for an imaginary orbital station. Establish its silhouette, reveal a detail, then pull away.',
      'Repeat the shape and palette in each frame. Leave space for dialogue and add lettering separately.',
      'Keep movement subtle within each panel. Compare the last frame with the next opening before editing together.'],
    zh: ['漫剧制作', '为虚构的空间站写三个情节节拍。先交代轮廓，再展示细节，最后拉远。',
      '重复使用同一造型和配色。留出对白空间，单独添加文字。',
      '每格只做小幅运动。剪辑前对照上一镜的结尾和下一镜的开场。']
  }
]
