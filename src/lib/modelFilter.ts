/**
 * 模型列表智能过滤：默认只保留明确支持图像生成/编辑的模型。
 * 过滤规则保守一些，避免误杀自定义命名的生图模型；误杀时可以通过
 * API 设置/创作浮层里的「显示全部模型」开关查看完整列表。
 */
export function isImageGenerationModel(id: string): boolean {
  const m = id.toLowerCase()

  // 明确排除对话/向量/语音/重排/审核/视觉理解/OCR 等非生图模型
  if (
    /(embed|embedding|rerank|moderation|tts|asr|speech|audio|transcribe|translation|classifier|guard|ocr|vision|vision-language|vlm|image-understanding|image-caption|describe)/.test(
      m
    )
  ) {
    return false
  }

  // 常见的图像生成 / 图像编辑模型特征
  return /((^|[-_/])(sd|wan)([-_/]|$)|seedream|seededit|gpt-image|dall-?e|nano-?banana|imagen|image|img|flux|stable-?diffusion|sdxl|sd[-_.]?\d|sd[-_.]?xl|recraft|ideogram|midjourney|niji|kolors|hunyuan-image|qwen-image|wan[-_.]?\d|wanx|t2i|i2i|text-to-image|img2img|image-to-image|kontext)/.test(
    m
  )
}

export function filterImageModels(models: string[], showAll: boolean): string[] {
  if (showAll) return models
  return models.filter(isImageGenerationModel)
}
