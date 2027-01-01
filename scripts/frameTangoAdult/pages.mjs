export const image = '/tools/nsfw-ai-image-generator'
export const video = '/tools/nsfw-ai-video-generator'

export function guides(zh) {
  const shared = zh
    ? ['从 FrameTango 18+ 入口创作的项目会单独存放吗？', '不会。主站与 18+ 子域只有营销页面不同。用同一账号从任一入口登录，画布数据都相同。从专区进入后创建的项目，回到主站用同一账号也能看到。']
    : ['Does FrameTango 18+ keep my projects separate?', 'No. Only the landing pages differ. When you sign in with the same account through frametango.com or nsfw.frametango.com, you access the same canvas data. Projects you create through either site appear in that account’s canvas.']
  const limits = zh
    ? ['FrameTango 的 NSFW 是什么意思？', '这是面向成年人的创作指南。可用输入和内容规则取决于所选模型与账号。即使已确认年龄，请求仍可能被拒绝。']
    : ['What does NSFW mean on FrameTango?', 'NSFW identifies an adults-only creative area. Available inputs and content rules depend on the selected model and your account. A request may be declined even after you confirm your age.']
  return [
    {
      path: '/',
      title: zh ? 'FrameTango 共享画布 | NSFW AI 图片与视频（18+）' : 'FrameTango NSFW | Shared Canvas for AI Images & Video (18+)',
      description: zh ? '用 Seedream 5.0 Pro 构思静帧，用 Seedance 2.5 设计动态镜头。请使用原账号登录，在同一 FrameTango 画布继续原有项目。' : 'Plan a still with Seedream 5.0 Pro or a shot with Seedance 2.5. Sign in with the same account to keep your projects on the same FrameTango canvas.',
      social: zh ? ['FrameTango 共享画布 · 图片与视频创作指南', '用 Seedream 5.0 Pro 构思静帧，用 Seedance 2.5 设计动态镜头。使用同一账号登录即可在同一画布查看原有项目。'] : ['FrameTango NSFW · Shared canvas (18+)', 'Plan a still with Seedream 5.0 Pro or a shot with Seedance 2.5. Sign in with your usual account to open your existing projects on the same FrameTango canvas.'],
      heading: zh ? '从一张静帧开始，或设计一个动态镜头' : 'Start with a still or plan a moving shot',
      lead: zh ? 'FrameTango 的 NSFW 指南仅面向年满 18 岁的成年人。图片指南帮你安排光线和构图，视频指南帮你决定什么要动、镜头停在哪里。' : 'FrameTango’s NSFW guides are for adults aged 18 and over. Use the image guide to set the light and composition. Use the video guide to decide what moves and where the shot ends.',
      faq: [shared, limits, zh
        ? ['我该选哪个模型？', '单张图片选 Seedream 5.0 Pro，先决定焦点。动态镜头选 Seedance 2.5，先想好首尾画面之间的变化。']
        : ['Which model should I choose?', 'For a single image, choose Seedream 5.0 Pro and decide what should be in focus. For a moving shot, choose Seedance 2.5 and plan what changes between the first and last frames.']]
    },
    {
      path: image,
      title: zh ? 'FrameTango 共享画布 | Seedream 5.0 Pro 图片指南（18+）' : 'NSFW AI Image Guide | Shared FrameTango Canvas (18+)',
      description: zh ? '用 Seedream 5.0 Pro 比较侧光和逆光。请使用原账号登录，在同一 FrameTango 画布继续原有项目。' : 'Compare side light and backlight with Seedream 5.0 Pro. Sign in with the same account to keep your projects on the same FrameTango canvas.',
      social: zh ? ['FrameTango 共享画布 · 哪种光线能突出手套？', '用 Seedream 5.0 Pro 比较侧光和逆光。使用同一账号登录即可在同一画布查看原有项目。'] : ['Which light makes the glove stand out? | Shared FrameTango canvas', 'Compare side light and backlight with Seedream 5.0 Pro. Sign in with your usual account to open your existing projects on the same FrameTango canvas.'],
      heading: zh ? '用 Seedream 5.0 Pro 构思 NSFW AI 图片' : 'Plan an NSFW AI image with Seedream 5.0 Pro',
      lead: zh ? '场景还没想好时，可以先写文字描述。如果已有构图思路且账号支持参考图，请使用有权上传的图片。' : 'Start with a description if you’re still exploring the scene. If you already have a composition in mind, use a reference you have permission to upload when that option is available.',
      lesson: zh ? '试试两种光位' : 'Try two lighting setups',
      steps: zh ? ['在图片节点选择 Seedream 5.0 Pro，先用方形画幅。', '描述场景与光线，生成前核对设置和预估积分。', '保持构图和主体描述不变，只改光线方向，对比阴影。'] : [
        'Choose Seedream 5.0 Pro in the image selector. Start with a square frame.',
        'Describe the scene and the light. Check the settings and credit estimate before generating.',
        'Keep the crop and subject the same in your next prompt. Change only the light direction and compare the shadows.'
      ],
      prompt: zh ? '空荡的化妆间里，一只黑色丝绸手套放在红色天鹅绒椅上。方形构图，暖光从左侧照来，对焦于缝线。' : 'A black silk glove rests on a red velvet chair in an empty dressing room. Square crop, warm light from the left, sharp focus on the stitching.',
      next: zh ? '把“暖光从左侧照来”改成“暖光从椅背后照来”，观察手套轮廓。' : 'Replace “warm light from the left” with “warm light from behind the chair.” Look at the outline of the glove.',
      faq: [shared, ...(zh ? [
        ['可以从参考图开始吗？', 'Seedream 5.0 Pro 提供文字与参考图输入。请核对账号是否有参考图选项，只上传自有或已获授权的图片。'],
        ['生成一张图片要多少积分？', '请在提交前查看画布中对应模型和参数的预估积分。调整参数会影响估算。']
      ] : [
        ['Can I start from a reference image?', 'FrameTango lists text and reference images as inputs for Seedream 5.0 Pro. Check that the reference option is available for your account. Use an image you own or have permission to upload.'],
        ['How much does an image cost?', 'Check the credit estimate for your selected model and settings in the canvas before you run the task. Changing the settings can change the estimate.']
      ]), limits]
    },
    {
      path: video,
      title: zh ? 'FrameTango 共享画布 | Seedance 2.5 视频指南（18+）' : 'NSFW AI Video Guide | Shared FrameTango Canvas (18+)',
      description: zh ? '用 Seedance 2.5 设计运镜和首帧。请使用原账号登录，在同一 FrameTango 画布继续原有项目。' : 'Plan a camera move and a first frame with Seedance 2.5. Sign in with the same account to keep your projects on the same FrameTango canvas.',
      social: zh ? ['FrameTango 共享画布 · 镜头该停在哪里？', '用 Seedance 2.5 设计运镜和首帧。使用同一账号登录即可在同一画布查看原有项目。'] : ['Where should the camera stop? | Shared FrameTango canvas', 'Plan a camera move and a first frame with Seedance 2.5. Sign in with your usual account to open your existing projects on the same FrameTango canvas.'],
      heading: zh ? '用 Seedance 2.5 设计 NSFW AI 视频' : 'Plan an NSFW AI video with Seedance 2.5',
      lead: zh ? '先确定观众最后看到的细节，再倒推开场画面，描述连接两者的一个动作。' : 'Begin with the last detail you want the viewer to see. Work backward to the opening frame, then describe one movement that connects the two.',
      lesson: zh ? '用文字设计镜头' : 'Write a shot from text',
      steps: zh ? ['在视频节点选择 Seedance 2.5，核对可用模式。如支持文生视频，先描述开场画面。', '加一个动作，指定停下的位置，让其他部分保持静止。', '生成前核对时长、画幅比例和预估积分。'] : [
        'Choose Seedance 2.5 and check the available input modes. If text-to-video is available, describe the opening scene.',
        'Add a single movement and a clear stopping point. Keep the rest of the scene still.',
        'Review the duration, aspect ratio and estimated credits before generating.'
      ],
      prompt: zh ? '空荡的化妆间里，一只黑色丝绸手套放在红色天鹅绒椅上。镜头缓慢推向手套，直到缝线铺满画面时停下。椅子保持不动。' : 'An empty dressing room. A black silk glove lies on a red velvet chair. The camera moves slowly toward the glove and stops when the stitching fills the frame. The chair stays still.',
      faq: [shared, ...(zh ? [
        ['能用自己的图片作为首帧吗？', '查看 Seedance 2.5 的输入控件。如有首帧选项，选择后添加有权使用的图片。普通参考图可以影响画面，但不一定能设定首帧。', 'image-to-video'],
        ['已有起始画面，该怎么写？', '描述想看到的变化。例如“缓慢推向缝线，手套与椅子保持静止”。回看时核对开场和最终构图。']
      ] : [
        ['Can I use my own image as the first frame?', 'Check the input controls for Seedance 2.5 on FrameTango. If a first-frame option is available, select it and add an image you have permission to use. A general reference image may influence the shot without setting its first frame.', 'image-to-video'],
        ['What should I write if I already have a starting image?', 'Describe the change you want to see. For the glove scene, try “Move slowly toward the stitching. Keep the glove and chair still.” Check the opening frame and the final crop in the result.']
      ]), limits]
    }
  ]
}
