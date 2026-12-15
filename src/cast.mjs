// The picker, live direction and replay use the same stable presenter IDs.
export const presenters = [
  {
    id: 'sketch',
    name: '小满',
    style: '手写速写',
    tone: '温柔好奇，关注手感',
    color: '#ffc476',
    rate: 0.97,
    pitch: 1.08,
    sample: '看这条弧线，起跳早了一小步，刚好会落在平台边上。',
    direction:
      '像耐心的画师陪玩家试手感，先指出细节，再说玩家的感受。用自然口语，偶尔邀请玩家观察。手写速写风，独立图用暖白纸底、深棕墨线、橙黄荧光笔。圈注用亮杏黄，圆头笔触、不完全重合的双线、略歪的手绘圈和弧形箭头，短标签用 KaiTi 或 cursive。',
  },
  {
    id: 'blueprint',
    name: '阿尺',
    style: '工程蓝图',
    tone: '冷静严谨，拆解原理',
    color: '#80d9ff',
    rate: 0.95,
    pitch: 0.91,
    sample: '起跳速度决定弧线的高度，水平速度决定落点。先看右边的虚线。',
    direction:
      '像简练的技术导演，从条件、参数或代码变化解释可观察的结果。只引用有依据的数值。工程蓝图风，独立图用深蓝底、青蓝细线、白字，重点用柠黄。圈注用直角引线、虚线轨迹、尺寸刻度和对齐的短标签。',
  },
  {
    id: 'arcade',
    name: '火花',
    style: '像素街机',
    tone: '明快直接，专盯时机',
    color: '#ff95b5',
    rate: 1.12,
    pitch: 1.04,
    sample: '盯住平台边缘，最后一步再跳！这样落地时还能接着冲。',
    direction:
      '像节奏明快的街机解说，用短句抓住操作时机和目标，强调下一步可以试什么，不夸大完成度。像素街机风，独立图用暗紫底、莓粉和薄荷绿高光。圈注用阶梯形像素箭头、方角框、分段轨迹和简短粗体字。',
  },
]
export const presenterFor = (id) => presenters.find((p) => p.id === id) || presenters[0]
export const defaultPreferences = () => ({
  presenter: presenters[0].id,
  engineer: { model: '', effort: '' },
  host: { model: '', effort: '' },
})

export const effortLabel = (value) =>
  ({
    none: '无',
    minimal: '最低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最高',
    ultra: '超高',
    persistent: '持续',
  })[value] ||
  value ||
  '自动'

// An empty model follows the CLI. Empty effort keeps live narration and
// playtest feedback quick, within the selected model's supported levels.
export function resolveChoice(choice, role, catalog, defaults, feedback = false) {
  const models = catalog?.models || []
  const base = defaults?.model ? defaults : catalog?.defaults
  const id = choice?.model || base?.model
  const model = models.find((m) => m.id === id)
  const quick = role === 'host' || feedback
  const preferred = quick ? 'low' : !choice?.model ? base?.effort : null
  const automatic = preferred && (!model || model.efforts.includes(preferred)) ? preferred : model?.effort
  return { model: id, effort: choice?.effort || automatic }
}
