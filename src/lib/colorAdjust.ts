import {
  ColorCurves,
  buildColorCurveLuts,
  emptyCurves,
  isCurvesIdentity,
  normalizeCurves,
} from './curves'
import { fetchAndLoadImage } from './imageFetch'

export interface ColorAdjustments {
  /** -100 ~ 100 */
  brightness: number
  /** -100 ~ 100 */
  contrast: number
  /** -100 ~ 100 */
  saturation: number
  /** -180 ~ 180 */
  hue: number
  /** PS 曲线：RGB 主通道 + R/G/B 单通道 */
  curves: ColorCurves
}

/** 记录在 shape.meta.colorAdj 中：原始资源 + 调色副本资源。 */
export interface ColorAdjMeta extends ColorAdjustments {
  originalAssetId: string
  adjustedAssetId: string
}

export const ZERO_ADJUSTMENTS: ColorAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  curves: emptyCurves(),
}

export function hasAdjustments(adj: ColorAdjustments): boolean {
  return (
    adj.brightness !== 0 ||
    adj.contrast !== 0 ||
    adj.saturation !== 0 ||
    adj.hue !== 0 ||
    !isCurvesIdentity(normalizeCurves(adj.curves))
  )
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max)
}

type Mat3 = [number, number, number, number, number, number, number, number, number]

function mul3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ]
}

function mul3v(a: Mat3, v: [number, number, number]): [number, number, number] {
  return [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ]
}

/**
 * 亮度/对比度/饱和度/色相 → 3x3 矩阵 + 偏移。
 * 顺序与之前 CSS filter（brightness contrast saturate hue-rotate）一致。
 */
function buildColorMatrix(adj: ColorAdjustments): {
  matrix: Mat3
  offset: [number, number, number]
} {
  const brightness = 1 + clamp(adj.brightness, -100, 100) / 100
  const contrast = 1 + clamp(adj.contrast, -100, 100) / 100
  const saturation = 1 + clamp(adj.saturation, -100, 100) / 100
  const hueDeg = clamp(adj.hue, -180, 180)

  let m: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  let o: [number, number, number] = [0, 0, 0]

  m = m.map((v) => v * brightness) as Mat3
  o = [o[0] * brightness, o[1] * brightness, o[2] * brightness]

  m = m.map((v) => v * contrast) as Mat3
  const contrastOffset = 0.5 - 0.5 * contrast
  o = [
    o[0] * contrast + contrastOffset,
    o[1] * contrast + contrastOffset,
    o[2] * contrast + contrastOffset,
  ]

  const sMat: Mat3 = [
    0.213 + 0.787 * saturation,
    0.715 - 0.715 * saturation,
    0.072 - 0.072 * saturation,
    0.213 - 0.213 * saturation,
    0.715 + 0.285 * saturation,
    0.072 - 0.072 * saturation,
    0.213 - 0.213 * saturation,
    0.715 - 0.715 * saturation,
    0.072 + 0.928 * saturation,
  ]
  m = mul3(sMat, m)
  o = mul3v(sMat, o)

  const rad = (hueDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const hMat: Mat3 = [
    0.213 + cos * 0.787 - sin * 0.213,
    0.715 - cos * 0.715 - sin * 0.715,
    0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143,
    0.715 + cos * 0.285 + sin * 0.14,
    0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787,
    0.715 - cos * 0.715 + sin * 0.715,
    0.072 + cos * 0.928 + sin * 0.072,
  ]
  m = mul3(hMat, m)
  o = mul3v(hMat, o)

  return { matrix: m, offset: o }
}

interface Luts {
  r: Uint8ClampedArray
  g: Uint8ClampedArray
  b: Uint8ClampedArray
}

export type ColorRenderEngine = 'webgl' | 'lut'

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAGMENT_SHADER = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uLut;
uniform vec3 uRow0;
uniform vec3 uRow1;
uniform vec3 uRow2;
uniform vec3 uOffset;

void main() {
  vec4 c = texture2D(uImage, vUv);
  vec3 rgb = vec3(dot(uRow0, c.rgb), dot(uRow1, c.rgb), dot(uRow2, c.rgb)) + uOffset;
  rgb = clamp(rgb, 0.0, 1.0);
  vec3 outRgb;
  // 256 级曲线 LUT（R/G/B 分别存在同一张 RGBA 纹理的对应通道）
  outRgb.r = texture2D(uLut, vec2((rgb.r * 255.0 + 0.5) / 256.0, 0.5)).r;
  outRgb.g = texture2D(uLut, vec2((rgb.g * 255.0 + 0.5) / 256.0, 0.5)).g;
  outRgb.b = texture2D(uLut, vec2((rgb.b * 255.0 + 0.5) / 256.0, 0.5)).b;
  gl_FragColor = vec4(outRgb, c.a);
}
`

function compileShader(gl: WebGLRenderingContext | WebGL2RenderingContext, type: number, src: string) {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('无法创建 shader')
  gl.shaderSource(shader, src)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'shader compile error'
    gl.deleteShader(shader)
    throw new Error(log)
  }
  return shader
}

/**
 * WebGL/WebGL2 片段着色器渲染。任何一步失败或上下文丢失都返回 null，
 * 由调用方自动回退到 Canvas 2D LUT。
 */
function tryRenderWebGL(
  image: HTMLImageElement,
  width: number,
  height: number,
  matrix: Mat3,
  offset: [number, number, number],
  luts: Luts
): string | null {
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null
  let program: WebGLProgram | null = null
  let imageTex: WebGLTexture | null = null
  let lutTex: WebGLTexture | null = null
  let buffer: WebGLBuffer | null = null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const attrs: WebGLContextAttributes = {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
    }
    gl =
      (canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null)
    if (!gl || gl.isContextLost()) return null

    const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (!Number.isFinite(maxTexture) || width > maxTexture || height > maxTexture) return null

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    program = gl.createProgram()
    if (!program) return null
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    gl.useProgram(program)

    // 图片纹理
    imageTex = gl.createTexture()
    if (!imageTex) return null
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, imageTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    if (gl.getError() !== gl.NO_ERROR) return null

    // 256 级曲线 LUT 纹理（256x1 RGBA）
    const lutData = new Uint8Array(256 * 4)
    for (let i = 0; i < 256; i++) {
      lutData[i * 4] = luts.r[i]
      lutData[i * 4 + 1] = luts.g[i]
      lutData[i * 4 + 2] = luts.b[i]
      lutData[i * 4 + 3] = 255
    }
    lutTex = gl.createTexture()
    if (!lutTex) return null
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, lutTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutData)

    // 全屏四边形
    buffer = gl.createBuffer()
    if (!buffer) return null
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    gl.uniform1i(gl.getUniformLocation(program, 'uImage'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'uLut'), 1)
    gl.uniform3f(
      gl.getUniformLocation(program, 'uRow0'),
      matrix[0],
      matrix[1],
      matrix[2]
    )
    gl.uniform3f(
      gl.getUniformLocation(program, 'uRow1'),
      matrix[3],
      matrix[4],
      matrix[5]
    )
    gl.uniform3f(
      gl.getUniformLocation(program, 'uRow2'),
      matrix[6],
      matrix[7],
      matrix[8]
    )
    gl.uniform3f(gl.getUniformLocation(program, 'uOffset'), offset[0], offset[1], offset[2])

    gl.viewport(0, 0, width, height)
    gl.disable(gl.BLEND)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    if (gl.isContextLost()) return null
    const dataUrl = canvas.toDataURL('image/png')
    return dataUrl && dataUrl.length > 10 ? dataUrl : null
  } catch {
    return null
  } finally {
    if (gl) {
      try {
        if (imageTex) gl.deleteTexture(imageTex)
        if (lutTex) gl.deleteTexture(lutTex)
        if (buffer) gl.deleteBuffer(buffer)
        if (program) gl.deleteProgram(program)
        // 主动释放上下文，避免反复调整时积累大量 WebGL 上下文
        const lose = gl.getExtension('WEBGL_lose_context')
        lose?.loseContext()
      } catch {
        // 清理失败不应影响已经生成的结果或回退逻辑
      }
    }
  }
}

/**
 * Canvas 2D 回退：使用 256 级 LUT + 颜色矩阵在 CPU 上逐像素处理。
 * 不依赖 ctx.filter，因此在 Chrome / Safari / Edge / Firefox 上都能工作。
 */
function renderWithCanvasLut(
  image: HTMLImageElement,
  width: number,
  height: number,
  matrix: Mat3,
  offset: [number, number, number],
  luts: Luts
): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 Canvas 2D 上下文')
  ctx.drawImage(image, 0, 0, width, height)

  let imageData: ImageData
  try {
    imageData = ctx.getImageData(0, 0, width, height)
  } catch {
    throw new Error('无法读取图片像素（跨域图片会污染 Canvas），请重新上传图片或改用本地代理')
  }

  const data = imageData.data
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = matrix
  const [o0, o1, o2] = offset
  const lutR = luts.r
  const lutG = luts.g
  const lutB = luts.b

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255

    const rr = clamp(m00 * r + m01 * g + m02 * b + o0, 0, 1)
    const gg = clamp(m10 * r + m11 * g + m12 * b + o1, 0, 1)
    const bb = clamp(m20 * r + m21 * g + m22 * b + o2, 0, 1)

    data[i] = lutR[Math.round(rr * 255)]
    data[i + 1] = lutG[Math.round(gg * 255)]
    data[i + 2] = lutB[Math.round(bb * 255)]
  }

  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * 以原图为源，应用亮度/对比度/饱和度/色相 + 曲线，返回新的 PNG data URL。
 * 优先 WebGL 片段着色器；不可用/上下文丢失时自动回退 Canvas 2D LUT。
 * 原图文件不会被修改（无损）。
 */
export async function renderColorAdjusted(
  src: string,
  adj: ColorAdjustments
): Promise<{ dataUrl: string; width: number; height: number; engine: ColorRenderEngine }> {
  const curves = normalizeCurves(adj.curves)
  const luts = buildColorCurveLuts(curves)
  const { matrix, offset } = buildColorMatrix({ ...adj, curves })

  // 统一通过 Blob 加载，避免外链图片污染 Canvas / WebGL 纹理上传失败
  const loaded = await fetchAndLoadImage(src)
  try {
    const { image, width, height } = loaded

    const webglUrl = tryRenderWebGL(image, width, height, matrix, offset, luts)
    if (webglUrl) {
      return { dataUrl: webglUrl, width, height, engine: 'webgl' }
    }

    const dataUrl = renderWithCanvasLut(image, width, height, matrix, offset, luts)
    return { dataUrl, width, height, engine: 'lut' }
  } finally {
    loaded.cleanup()
  }
}
