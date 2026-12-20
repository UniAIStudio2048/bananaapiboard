// Qwen Audio 3.1 Flash 系统音色与试听来源
// https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list
// 每条依次为原始 ID、名称、固定展示编号、性别、主要语言、场景、使用建议、样音文件。
const catalog = [
  ['longanhuan_v3.1', '龙安欢', '200001', 'female', '中文', ['社交陪伴', '方言'], '开朗的日常对话和好物推荐，试听为重庆话', '6a4b3c2d1e0f9ced.wav'],
  ['longanlingxin_v3.1', '龙安灵心', '200002', 'female', '中文', ['社交陪伴', '方言'], '温柔的睡前陪伴和心情分享，试听为云南话', '6a4b3c2d1e0f9ce1.wav'],
  ['longanfengyue_v3.1', '龙安风悦', '200003', 'female', '中文', ['广播', '方言'], '生活播报和家常故事，试听为东北话', '6a4b3c2d1e0f9ce4.wav'],
  ['xunanchuan_v3.1', '许南川', '200004', 'male', '中文', ['有声书', '方言'], '情感独白和散文夜读，试听为甘肃话', '6a4b3c2d1e0f9cf9.wav'],
  ['yuxiaoyun_v3.1', '于小云', '200005', 'female', '中文', ['广告营销', '广播', '客服助手', '旁白'], '亲切有活力，适合电台开场、产品介绍和客服问候', '6a4b3c2d1e0f9cfd.wav'],
  ['qiaoxiaojiao_v3.1', '乔小娇', '200006', 'female', '中文', ['广告营销', '客服助手', '有声书'], '俏皮可爱，适合童趣故事和新品推荐', '6a4b3c2d1e0f9cfc.wav'],
  ['xiaxiaochen_v3.1', '夏小晨', '200007', 'female', '中文', ['广告营销', '有声书'], '明亮轻快，适合青春故事和活动预告', '6a4b3c2d1e0f9cf2.wav'],
  ['anmingyuan_v3.1', '安明远', '200008', 'male', '中文', ['广告营销', '有声书', '旁白'], '清亮自然，适合纪实旁白和产品解说', '6a4b3c2d1e0f9cf1.wav'],
  ['wenhuaiqing_v3.1', '温怀清', '200009', 'female', '中文', ['儿童故事', '客服助手', '广告营销', '新闻播报'], '轻柔清晰，适合绘本故事和校园广播', '6a4b3c2d1e0f9cf0.wav'],
  ['anxiaolan_v3.1', '安小岚', '200010', 'female', '中文', ['有声书', '客服助手', '旁白', '新闻播报', '广告营销'], '清甜干净，适合生活资讯和旅行旁白', '6a4b3c2d1e0f9cf7.wav'],
  ['xieshurou_v3.1', '谢舒柔', '200011', 'female', '中文', ['有声书', '客服助手', '旁白'], '柔和知性，适合散文阅读和服务讲解', '6a4b3c2d1e0f9cf5.wav'],
  ['baiqinglan_v3.1', '白清岚', '200012', 'female', '中文', ['语音助手', '客服助手'], '清新明快，适合语音问答和操作提示', '6a4b3c2d1e0f9c0b.wav'],
  ['xuyuyuan_v3.1', '许玉远', '200013', 'female', '中文', ['广告营销', '新闻播报', '旁白', '客服助手', '有声书'], '成熟从容，适合品牌故事和新闻专题', '6a4b3c2d1e0f9c0a.wav'],
  ['anruorou_v3.1', '安若柔', '200014', 'female', '中文', ['旁白', '语音助手'], '带轻柔气声，适合情感独白和日程提醒', '6a4b3c2d1e0f9c09.wav'],
  ['wenhuaizhi_v3.1', '闻怀之', '200015', 'female', '中文', ['有声书', '新闻播报', '广告营销', '客服助手', '旁白'], '沉稳大方，适合人物传记和资讯解读', '6a4b3c2d1e0f9c08.wav'],
  ['xiaoxingzhi_v3.1', '萧行之', '200016', 'female', '中文', ['新闻播报', '有声书', '旁白', '客服助手'], '端庄典雅，适合文化纪录片和新闻播报', '6a4b3c2d1e0f9c0f.wav'],
  ['guyunshu_v3.1', '顾云舒', '200017', 'female', '中文', ['音乐电台', '客服助手', '有声书', '旁白'], '稳重舒展，适合音乐串场和电台夜读', '6a4b3c2d1e0f9c0e.wav'],
  ['huozhuoshi_v3.1', '霍拙石', '200018', 'male', '中文', ['有声书', '广告营销', '旁白'], '声音清亮，适合冒险故事和短片旁白', '6a4b3c2d1e0f9c0d.wav'],
  ['yeqinghe_v3.1', '叶清禾', '200019', 'female', '中文', ['有声书', '广告营销', '旁白', '客服助手'], '温柔亲近，适合生活随笔和品牌叙事', '6a4b3c2d1e0f9c0c.wav'],
  ['yunhuanhuan_v3.1', '云欢欢', '200020', 'female', '中文', ['有声书', '旁白', '客服助手'], '热情高扬，适合热闹的故事场面和活动引导', '6a4b3c2d1e0f9c03.wav'],
  ['xuxiaoqiao_v3.1', '徐小俏', '200021', 'female', '中文', ['有声书', '旁白', '客服助手'], '自然俏皮，适合轻喜剧旁白和趣味问答', '6a4b3c2d1e0f9c02.wav'],
  ['baianran_v3.1', '白安然', '200022', 'female', '中文', ['配音讲解', '有声书', '旁白'], '低沉有厚度，适合悬疑故事和深度解说', '6a4b3c2d1e0f9c01.wav'],
  ['xuyanchu_v3.1', '许言初', '200023', 'female', '中文', ['新闻播报', '有声书'], '语气沉稳，适合新闻简报和纪实作品', '6a4b3c2d1e0f9c00.wav'],
  ['yezhiqing_v3.1', '叶知晴', '200024', 'female', '中文', ['儿童故事', '客服助手', '语音助手'], '轻松自然，适合儿童问答和睡前故事', '6a4b3c2d1e0f9c05.wav'],
  ['andi_v3.1', '安迪', '200025', 'male', '中文', ['语音助手'], '带美式口音，适合出行助手和双语提醒', '6a4b3c2d1e0f9c1b.wav'],
  ['anyuqing_v3.1', '安语晴', '200026', 'female', '中文', ['语音助手', '旁白', '新闻播报'], '甜美清晰，适合早间资讯和日常提醒', '6a4b3c2d1e0f9c1a.wav'],
  ['linxiaoling_v3.1', '林小灵', '200027', 'female', '中文', ['语音助手'], '轻甜灵动，适合互动问答和智能设备提示', '6a4b3c2d1e0f93c1.wav'],
  ['longfeifei_v3.1', '龙菲菲', '200028', 'female', '中文', ['社交陪伴'], '甜美亲切，适合朋友闲聊和趣味互动', '6a4b3c2d1e0f93c0.wav'],
  ['longjing_v3.1', '龙婧', '200029', 'female', '中文', ['新闻播报'], '沉着平稳，适合时事快讯和财经播报', '6a4b3c2d1e0f93c7.wav'],
  ['longqiang_v3.1', '龙嫱', '200030', 'female', '中文', ['社交陪伴'], '富有浪漫气息，适合约会对白和情书独白', '6a4b3c2d1e0f93c6.wav'],
  ['longyan_v3.1', '龙颜', '200031', 'female', '中文', ['社交陪伴'], '温暖自然，适合家常闲聊和情绪陪伴', '6a4b3c2d1e0f93c5.wav'],
  ['longxiaobai_v3.1', '龙小白', '200032', 'female', '中文', ['新闻播报'], '声音有磁性，适合新闻提要和深度报道', '6a4b3c2d1e0f93c4.wav'],
  ['longyue_v3.1', '龙悦', '200033', 'female', '中文', ['有声书'], '温暖耐听，适合成长小说和人物故事', '6a4b3c2d1e0f93db.wav'],
  ['longcheng_v3.1', '龙橙', '200034', 'male', '中文', ['社交陪伴'], '理性有亲和力，适合知识问答和谈心', '6a4b3c2d1e0f93da.wav'],
  ['longlaotie_v3.1', '龙老铁', '200035', 'male', '中文', ['方言'], '直爽的东北口音，适合生活段子和乡土对白', '6a4b3c2d1e0f93d9.wav'],
  ['longshao_v3.1', '龙邵', '200036', 'male', '中文', ['社交陪伴'], '朝气十足，适合运动打卡和朋友间的鼓励', '6a4b3c2d1e0f93d8.wav'],
  ['longshu_v3.1', '龙书', '200037', 'male', '中文', ['新闻播报'], '沉稳有磁性，适合晚间新闻和时局分析', '6a4b3c2d1e0f93df.wav'],
  ['longze_v3.1', '龙泽', '200038', 'male', '中文', ['社交陪伴'], '自然有朝气，适合早安问候和生活分享', '6a4b3c2d1e0f93de.wav'],
  ['longhao_v3.1', '龙浩', '200039', 'male', '中文', ['社交陪伴'], '略带忧郁，适合回忆往事和情感对白', '6a4b3c2d1e0f93dd.wav'],
  ['longjin_v3.1', '龙津', '200040', 'male', '中文', ['诗词朗诵'], '温润舒缓，适合现代诗和抒情散文', '6a4b3c2d1e0f93dc.wav'],
  ['longnan_v3.1', '龙楠', '200041', 'male', '中文', ['有声书'], '从容睿智，适合历史读物和科普故事', '6a4b3c2d1e0f93d3.wav'],
  ['longshuo_v3.1', '龙硕', '200042', 'male', '中文', ['新闻播报'], '干练利落，适合行业动态和科技资讯', '6a4b3c2d1e0f93d2.wav'],
  ['longtian_v3.1', '龙天', '200043', 'male', '中文', ['社交陪伴'], '理性沉着，适合职场交流和观点讨论', '6a4b3c2d1e0f93d1.wav'],
  ['longxiaocheng_v3.1', '龙小诚', '200044', 'male', '中文', ['社交陪伴'], '磁性低音，适合深夜电台和私语独白', '6a4b3c2d1e0f93d0.wav'],
  ['loongbella_v3.1', 'Bella', '200045', 'female', '英语', ['英文', '新闻播报'], '知性干练，适合英文快讯和国际新闻', '6a4b3c2d1e0f93d6.wav'],
  ['Emily_v3.1', 'Emily', '200046', 'female', '英式英语', ['英文'], '英式发音，适合英语听力示范和课堂导读', '6a4b3c2d1e0f9c19.wav'],
  ['Luna_v3.1', 'Luna', '200047', 'female', '英式英语', ['英文'], '英式发音，适合文学选读和旅行随笔', '6a4b3c2d1e0f9c18.wav'],
  ['Eric_v3.1', 'Eric', '200048', 'male', '英式英语', ['英文'], '英式发音，适合历史讲述和博物馆导览', '6a4b3c2d1e0f9c1f.wav'],
  ['Luca_v3.1', 'Luca', '200049', 'male', '英式英语', ['英文'], '英式发音，适合商务会话和职场教学', '6a4b3c2d1e0f9c1e.wav'],
  ['Abby_v3.1', 'Abby', '200050', 'female', '美式英语', ['英文'], '美式发音，适合日常问候和口语跟读', '6a4b3c2d1e0f9c1d.wav'],
  ['Annie_v3.1', 'Annie', '200051', 'female', '美式英语', ['英文'], '美式发音，适合儿童绘本和英语启蒙', '6a4b3c2d1e0f9c1c.wav'],
  ['Ava_v3.1', 'Ava', '200052', 'female', '美式英语', ['英文'], '美式发音，适合新品介绍和品牌广告', '6a4b3c2d1e0f9c13.wav'],
  ['Beth_v3.1', 'Beth', '200053', 'female', '美式英语', ['英文'], '美式发音，适合知识讲解和课程开场', '6a4b3c2d1e0f9c12.wav'],
  ['Betty_v3.1', 'Betty', '200054', 'female', '美式英语', ['英文'], '美式发音，适合生活分享和旅行短片', '6a4b3c2d1e0f9c11.wav'],
  ['Cally_v3.1', 'Cally', '200055', 'female', '美式英语', ['英文'], '美式发音，适合门店接待和服务问答', '6a4b3c2d1e0f9c10.wav'],
  ['Cindy_v3.1', 'Cindy', '200056', 'female', '美式英语', ['英文'], '美式发音，适合校园对白和情景会话', '6a4b3c2d1e0f9c17.wav'],
  ['Donna_v3.1', 'Donna', '200057', 'female', '美式英语', ['英文'], '美式发音，适合个人随笔和故事朗读', '6a4b3c2d1e0f9c16.wav'],
  ['Andy_v3.1', 'Andy', '200058', 'male', '美式英语', ['英文'], '美式发音，适合运动解说和游戏介绍', '6a4b3c2d1e0f9c15.wav'],
  ['Brian_v3.1', 'Brian', '200059', 'male', '美式英语', ['英文'], '美式发音，适合商务简报和科技播客', '6a4b3c2d1e0f9c14.wav'],
  ['David_v3.1', 'David', '200060', 'male', '美式英语', ['英文'], '美式发音，适合纪录片旁白和人文故事', '6a4b3c2d1e0f9c2b.wav'],
  ['longanyuanfei_v3.1', '龙安元妃', '200061', 'female', '中文', ['社交陪伴'], '高傲的宫廷角色，适合后宫对话和独白', '6a4b3c2d1e0f9c2a.wav'],
  ['longanlingxi_v3.1', '龙安灵希', '200062', 'female', '中文', ['社交陪伴'], '甜美可爱，适合暖心问候和日常陪伴', '6a4b3c2d1e0f9c2f.wav'],
  ['longhuohuo_v3.1', '龙火火', '200063', 'male', '中文', ['角色音'], '顽皮的少年口吻，适合冒险动画和校园对白', '6a4b3c2d1e0f9c28.wav'],
  ['longyingtao_v3.1', '龙应桃', '200064', 'female', '中文', ['客服助手'], '温柔镇定，适合售后答疑和客户安抚', '6a4b3c2d1e0f9c2e.wav'],
  ['longanya_v3.1', '龙安雅', '200065', 'female', '中文', ['社交陪伴'], '优雅大方，适合访谈交流和礼仪场景', '6a4b3c2d1e0f9c2d.wav'],
  ['longwan_v3.1', '龙婉', '200066', 'female', '中文', ['社交陪伴'], '细腻轻柔，适合睡前聊天和情感倾诉', '6a4b3c2d1e0f9c2c.wav'],
  ['longxing_v3.1', '龙星', '200067', 'female', '中文', ['社交陪伴'], '温婉亲切，适合邻里对话和日常问候', '6a4b3c2d1e0f9c23.wav'],
  ['longhua_v3.1', '龙华', '200068', 'female', '中文', ['社交陪伴'], '甜美有活力，适合出游邀约和朋友打趣', '6a4b3c2d1e0f9c22.wav'],
  ['longhan_v3.1', '龙寒', '200069', 'male', '中文', ['社交陪伴'], '温暖深情，适合恋爱对白和重逢独白', '6a4b3c2d1e0f9c21.wav'],
  ['longanzhi_v3.1', '龙安智', '200070', 'male', '中文', ['社交陪伴'], '成熟睿智，适合人生建议和长谈', '6a4b3c2d1e0f9c20.wav'],
  ['longzhe_v3.1', '龙哲', '200071', 'male', '中文', ['社交陪伴'], '略显拘谨又体贴，适合生活喜剧和安慰对白', '6a4b3c2d1e0f9c27.wav'],
  ['longanyang_v3.1', '龙安洋', '200072', 'male', '中文', ['社交陪伴'], '阳光开朗，适合校园互动和青春对白', '6a4b3c2d1e0f9c26.wav'],
  ['libai_v3.1', '李白', '200073', 'male', '中文', ['诗词朗诵'], '古风诗人口吻，适合唐诗朗读和古典诗会', '6a4b3c2d1e0f9c25.wav'],
  ['loongstella_v3.1', 'Stella', '200074', 'female', '中文', ['新闻播报'], '清爽利落，适合新闻快报和赛事资讯', '6a4b3c2d1e0f9c38.wav'],
  ['longyuan_v3.1', '龙媛', '200075', 'female', '中文', ['有声书'], '温暖舒缓，适合治愈故事和情感散文', '6a4b3c2d1e0f9c3f.wav'],
  ['longmiao_v3.1', '龙妙', '200076', 'female', '中文', ['有声书'], '语调起伏鲜明，适合戏剧故事和情节演绎', '6a4b3c2d1e0f9c3e.wav'],
  ['longsanshu_v3.1', '龙三叔', '200077', 'male', '中文', ['有声书'], '沉稳厚实，适合推理小说和历史传记', '6a4b3c2d1e0f9c3d.wav'],
  ['longanli_v3.1', '龙安莉', '200078', 'female', '中文', ['语音助手'], '从容利落，适合出行导航和行程安排', '6a4b3c2d1e0f9c3c.wav'],
  ['longanwen_v3.1', '龙安温', '200079', 'female', '中文', ['语音助手'], '优雅知性，适合智能问答和会议提醒', '6a4b3c2d1e0f9c33.wav'],
  ['longanlang_v3.1', '龙安朗', '200080', 'male', '中文', ['语音助手'], '清爽简洁，适合设备操作和任务确认', '6a4b3c2d1e0f9c32.wav'],
  ['longxiaoxia_v3.1', '龙小夏', '200081', 'female', '中文', ['语音助手'], '沉稳有力，适合重要通知和安全提示', '6a4b3c2d1e0f9c31.wav'],
  ['longanchong_v3.1', '龙安冲', '200082', 'male', '中文', ['直播带货'], '热情有感染力，适合直播商品介绍和促销倒计时', '6a4b3c2d1e0f9c30.wav'],
]

const systemVoices = new Map(catalog.map(([id, name, displayId, gender, language, scenes, description, file]) => [
  id, { id, name, displayId, gender, language, scenes, description,
    previewUrl: `https://g-adoc.alcasset.com/media/maas_docs/sfm-cn/common/audios/${file}` }
]))

export async function loadQwenCatalog(client, model) {
  try {
    return await client.get('/api/audio/qwen-voices?model=' + encodeURIComponent(model))
  } catch (error) {
    // 旧版个人音色接口不提供模型字段，只用于原有的固定 Qwen 模型。
    if (error.status !== 404 || model !== 'qwen-tts') throw error
    const { data } = await client.get('/api/audio/user-voices?provider=qwen')
    return { voices: data.filter(voice => voice.provider === 'qwen' && (!voice.model || voice.model === model)) }
  }
}

export function getQwenVoices({ system, voices = [] }) {
  const entries = system
    ? new Map(Object.entries(system).map(([id, name]) => [id, { ...systemVoices.get(id), id, name }]))
    : new Map(systemVoices)
  const sources = { voice_design: '音色设计', voice_clone: '声音克隆' }
  for (const { sourceVoice, name, previewUrl, capability, transcript } of voices) {
    if (sourceVoice) entries.set(sourceVoice, {
      id: sourceVoice, name, previewUrl, personal: true, description: transcript,
      scenes: [sources[capability] || '我的音色']
    })
  }
  return [...entries.values()]
}
