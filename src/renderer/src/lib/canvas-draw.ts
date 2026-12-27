import { CaptionStyle, filterCss } from '../../../shared/captions'

export interface CaptionWordItem {
  word: string
  active?: boolean
}

export interface CaptionSlice {
  words: CaptionWordItem[]
  fullText: string
}

const SAMPLE_WORDS = [
  'WATCH',
  'WHAT',
  'HAPPENS',
  'WHEN',
  'THIS',
  'BLADE',
  'HITS',
  'THE',
  'METAL'
]

/**
 * Returns currently visible words based on video timestamp t and animation mode
 */
export function captionAt(
  customWords: string[] | null,
  t: number,
  totalSec = 60,
  animation: 'karaoke' | 'word' | 'phrase' = 'karaoke'
): CaptionSlice {
  const words = customWords && customWords.length > 0 ? customWords : SAMPLE_WORDS
  const loopDuration = 3.6
  const cycleTime = t % loopDuration
  const progress = cycleTime / loopDuration
  const activeIndex = Math.min(words.length - 1, Math.floor(progress * words.length))

  if (animation === 'word') {
    return {
      words: [{ word: words[activeIndex], active: true }],
      fullText: words[activeIndex]
    }
  }

  if (animation === 'phrase') {
    const groupSize = 5
    const groupIndex = Math.floor(activeIndex / groupSize)
    const start = groupIndex * groupSize
    const group = words.slice(start, start + groupSize).map((w) => ({ word: w, active: false }))
    return {
      words: group,
      fullText: group.map((g) => g.word).join(' ')
    }
  }

  // 'karaoke': 3 words, with active word highlighted
  const groupSize = 3
  const groupIndex = Math.floor(activeIndex / groupSize)
  const start = groupIndex * groupSize
  const group = words.slice(start, start + groupSize).map((w, idx) => ({
    word: w,
    active: start + idx === activeIndex
  }))

  return {
    words: group,
    fullText: group.map((g) => g.word).join(' ')
  }
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fill()
}

/**
 * Draws the full video frame, handling mirror, 9:16 background blur, vertical scale,
 * split top/bottom blur masks, and caption removal blur box.
 */
export function drawVideoFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  W: number,
  H: number,
  style: CaptionStyle
): void {
  if (!video.videoWidth || !video.videoHeight) {
    ctx.fillStyle = '#05070c'
    ctx.fillRect(0, 0, W, H)
    return
  }

  const vW = video.videoWidth
  const vH = video.videoHeight
  const videoRatio = vW / vH
  const canvasRatio = W / H // 540 / 960 = 0.5625

  // Start every frame from black, like the render. Without this, empty bands kept old frames
  // (and old mask blur) and the preview showed blur the video did not have.
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, W, H)
  ctx.restore()

  ctx.save()

  // 1. Horizontal mirror flip
  if (style.mirror) {
    ctx.translate(W, 0)
    ctx.scale(-1, 1)
  }

  // 2. Main video rendering (with background blur if enabled)
  if (style.blur) {
    // 2a. Background cover layer (blurred + darkened)
    let bgW = W
    let bgH = H
    let bgX = 0
    let bgY = 0

    if (videoRatio > canvasRatio) {
      bgH = H
      bgW = H * videoRatio
      bgX = (W - bgW) / 2
    } else {
      bgW = W
      bgH = W / videoRatio
      bgY = (H - bgH) / 2
    }

    const blurVal = Math.max(4, (style.blurAmount || 24) * (W / 540))
    ctx.save()
    ctx.filter = `blur(${blurVal.toFixed(1)}px) brightness(0.7)`
    ctx.drawImage(video, bgX, bgY, bgW, bgH)
    ctx.restore()

    // 2b. Foreground fit layer (contain, stretched vertically by scale + color filter)
    let fgW = W
    let fgH = H
    let fgX = 0
    let fgY = 0

    if (videoRatio > canvasRatio) {
      fgW = W
      fgH = W / videoRatio
      fgX = 0
      fgY = (H - fgH) / 2
    } else {
      fgH = H
      fgW = H * videoRatio
      fgX = (W - fgW) / 2
      fgY = 0
    }

    const scale = style.scale || 1
    const scaledH = fgH * scale
    const scaledY = fgY - (scaledH - fgH) / 2

    ctx.save()
    ctx.filter = filterCss(style.filter, style.filterStrength)
    ctx.drawImage(video, fgX, scaledY, fgW, scaledH)
    ctx.restore()
  } else {
    // Blur is off: cover-fitted video stretched by scale
    let cvW = W
    let cvH = H
    let cvX = 0
    let cvY = 0

    if (videoRatio > canvasRatio) {
      cvH = H
      cvW = H * videoRatio
      cvX = (W - cvW) / 2
    } else {
      cvW = W
      cvH = W / videoRatio
      cvY = (H - cvH) / 2
    }

    const scale = style.scale || 1
    const scaledH = cvH * scale
    const scaledY = cvY - (scaledH - cvH) / 2

    ctx.save()
    ctx.filter = filterCss(style.filter, style.filterStrength)
    ctx.drawImage(video, cvX, scaledY, cvW, scaledH)
    ctx.restore()
  }

  // 3. Top Split Blur Mask
  if (style.maskTop && style.maskTop > 0) {
    const topH = Math.min(H * 0.45, H * style.maskTop)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, W, topH)
    ctx.clip()

    const maskBlurPx = (style.maskBlur || 20) * (W / 540)
    ctx.filter = `blur(${maskBlurPx.toFixed(1)}px)`
    // Draw zoomed 1.1x
    const zoom = 1.1
    const zW = W * zoom
    const zH = H * zoom
    const zX = (W - zW) / 2
    const zY = (H - zH) / 2
    ctx.drawImage(video, zX, zY, zW, zH)
    ctx.restore()
  }

  // 4. Bottom Split Blur Mask
  if (style.maskBottom && style.maskBottom > 0) {
    const btmH = Math.min(H * 0.45, H * style.maskBottom)
    const btmY = H - btmH
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, btmY, W, btmH)
    ctx.clip()

    const maskBlurPx = (style.maskBlur || 20) * (W / 540)
    ctx.filter = `blur(${maskBlurPx.toFixed(1)}px)`
    const zoom = 1.1
    const zW = W * zoom
    const zH = H * zoom
    const zX = (W - zW) / 2
    const zY = (H - zH) / 2
    ctx.drawImage(video, zX, zY, zW, zH)
    ctx.restore()
  }

  // The removal box is placed in screen space, so undo the mirror first
  ctx.restore()

  // 5. Burned-in Caption Removal Blur Box
  if (style.removal && style.removal.on) {
    const rx = style.removal.x * W
    const ry = style.removal.y * H
    const rw = style.removal.w * W
    const rh = style.removal.h * H
    const blurAmount = (style.removal.amount || 24) * (W / 540)

    ctx.save()
    ctx.beginPath()
    ctx.rect(rx, ry, rw, rh)
    ctx.clip()

    // Smoothly blur the canvas region under the removal box
    ctx.filter = `blur(${blurAmount.toFixed(1)}px)`
    ctx.drawImage(ctx.canvas, 0, 0, W, H)
    ctx.restore()
  }
}

/**
 * Draws animated captions with full template, font, highlight, preset, and animation support
 */
export function drawCaption(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  capSlice: CaptionSlice,
  style: CaptionStyle
): { x: number; y: number; w: number; h: number } | null {
  if (!style.enabled || !capSlice.words.length) return null

  const scale = W / 540
  const fontSize = Math.max(16, (style.size || 42) * scale)
  const fontFam = style.font || 'Sora'
  const isHeavy = ['bold', 'pop', 'hormozi', 'beast', 'gamer'].includes(style.preset)
  ctx.font = `${isHeavy ? '900' : '700'} ${fontSize}px "${fontFam}", sans-serif`
  ctx.textBaseline = 'middle'

  // Measure full line and individual words
  const spaceWidth = ctx.measureText(' ').width
  const wordMeasurements = capSlice.words.map((item) => ({
    item,
    width: ctx.measureText(item.word).width
  }))

  const totalTextWidth =
    wordMeasurements.reduce((acc, curr) => acc + curr.width, 0) +
    (wordMeasurements.length - 1) * spaceWidth

  // Determine Caption Center (X, Y)
  let cx = W * 0.5
  let cy = H * 0.78

  if (style.position === 'top') {
    cy = H * 0.16
  } else if (style.position === 'middle') {
    cy = H * 0.5
  } else if (style.position === 'bottom') {
    cy = H * 0.78
  } else if (style.position === 'manual') {
    cx = (style.x ?? 0.5) * W
    cy = (style.y ?? 0.78) * H
  }

  let startX = cx - totalTextWidth / 2
  if (style.align === 'left') {
    startX = cx - totalTextWidth / 2
  } else if (style.align === 'right') {
    startX = cx + totalTextWidth / 2 - totalTextWidth
  }

  const boxPadX = 14 * scale
  const boxPadY = 8 * scale
  const boxH = fontSize + boxPadY * 2
  const boxW = totalTextWidth + boxPadX * 2
  const boxX = startX - boxPadX
  const boxY = cy - boxH / 2

  // Background Box Rendering (for 'box' preset or templates with bgOpacity > 0)
  if (style.preset === 'box' || (style.bgOpacity && style.bgOpacity > 0)) {
    ctx.save()
    const op = style.bgOpacity !== undefined ? style.bgOpacity : 0.7
    ctx.fillStyle = hexToRgba(style.bg || '#000000', op)
    fillRoundedRect(ctx, boxX, boxY, boxW, boxH, 8 * scale)
    ctx.restore()
  }

  // Draw Words with active highlighting & preset styling
  let currX = startX
  for (const m of wordMeasurements) {
    const word = m.item.word
    const isActive = m.item.active
    const textColor = isActive ? style.highlight : style.color

    ctx.save()

    // Apply Presets
    switch (style.preset) {
      case 'bold': {
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 6 * scale
        ctx.lineJoin = 'round'
        ctx.strokeText(word, currX, cy)
        ctx.shadowColor = 'rgba(0,0,0,0.85)'
        ctx.shadowBlur = 6 * scale
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'neon': {
        // Glowing neon look with multilayered shadow
        ctx.shadowColor = isActive ? style.highlight : '#38BDF8'
        ctx.shadowBlur = 18 * scale
        ctx.strokeStyle = isActive ? style.highlight : '#38BDF8'
        ctx.lineWidth = 4 * scale
        ctx.strokeText(word, currX, cy)
        ctx.fillStyle = '#FFFFFF'
        ctx.fillText(word, currX, cy)
        break
      }
      case 'outline': {
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 8 * scale
        ctx.lineJoin = 'round'
        ctx.strokeText(word, currX, cy)
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'pop': {
        // Comic / 3D punch look
        ctx.strokeStyle = '#000000'
        ctx.lineWidth = 7 * scale
        ctx.strokeText(word, currX, cy)
        ctx.shadowOffsetX = 3 * scale
        ctx.shadowOffsetY = 4 * scale
        ctx.shadowColor = '#000000'
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'shadow': {
        ctx.shadowOffsetX = 4 * scale
        ctx.shadowOffsetY = 4 * scale
        ctx.shadowColor = '#000000'
        ctx.shadowBlur = 3 * scale
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'minimal': {
        ctx.shadowColor = 'rgba(0,0,0,0.5)'
        ctx.shadowBlur = 4 * scale
        ctx.shadowOffsetY = 2 * scale
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'classic': {
        ctx.shadowColor = 'rgba(0,0,0,0.6)'
        ctx.shadowBlur = 3 * scale
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
      case 'box':
      default: {
        ctx.shadowColor = 'rgba(0,0,0,0.7)'
        ctx.shadowBlur = 3 * scale
        ctx.fillStyle = textColor
        ctx.fillText(word, currX, cy)
        break
      }
    }

    ctx.restore()
    currX += m.width + spaceWidth
  }

  return { x: boxX, y: boxY, w: boxW, h: boxH }
}

/**
 * Draws multi-line static text overlay with rounded background pill
 */
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  overlay?: CaptionStyle['overlay']
): void {
  if (!overlay || !overlay.text || !overlay.text.trim()) return

  const scale = W / 540
  const fontSize = Math.max(14, (overlay.size || 28) * scale)
  const fontFam = overlay.font || 'Sora'
  ctx.font = `800 ${fontSize}px "${fontFam}", sans-serif`
  ctx.textBaseline = 'middle'

  const lines = overlay.text.split('\n').slice(0, 4)
  const lineHeight = fontSize * 1.3
  const totalH = lines.length * lineHeight

  // Measure max width
  let maxW = 0
  for (const line of lines) {
    const w = ctx.measureText(line).width
    if (w > maxW) maxW = w
  }

  const cx = (overlay.x ?? 0.5) * W
  const cy = (overlay.y ?? 0.15) * H

  const padX = 14 * scale
  const padY = 8 * scale
  const boxW = maxW + padX * 2
  const boxH = totalH + padY * 2
  const boxX = cx - boxW / 2
  const boxY = cy - boxH / 2

  // Background pill
  if (overlay.bgOpacity > 0) {
    ctx.save()
    ctx.fillStyle = hexToRgba(overlay.bg || '#000000', overlay.bgOpacity)
    fillRoundedRect(ctx, boxX, boxY, boxW, boxH, 10 * scale)
    ctx.restore()
  }

  // Draw lines
  let lineY = cy - totalH / 2 + lineHeight / 2
  for (const line of lines) {
    ctx.save()
    ctx.fillStyle = overlay.color || '#FFFFFF'
    ctx.shadowColor = 'rgba(0,0,0,0.7)'
    ctx.shadowBlur = 4 * scale
    ctx.textAlign = overlay.align || 'center'
    const drawX =
      overlay.align === 'left' ? boxX + padX : overlay.align === 'right' ? boxX + boxW - padX : cx
    ctx.fillText(line, drawX, lineY)
    ctx.restore()
    lineY += lineHeight
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  let r = 0
  let g = 0
  let b = 0

  if (clean.length === 6) {
    r = parseInt(clean.substring(0, 2), 16)
    g = parseInt(clean.substring(2, 4), 16)
    b = parseInt(clean.substring(4, 6), 16)
  } else if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16)
    g = parseInt(clean[1] + clean[1], 16)
    b = parseInt(clean[2] + clean[2], 16)
  }

  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
