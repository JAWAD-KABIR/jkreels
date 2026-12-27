import { CaptionStyle, filterCss } from './captions'

export interface AssSubtitleStyle {
  fontName: string
  fontSize: number
  primaryColor: string // ASS hex format &H00BBGGRR
  highlightColor: string // ASS hex format &H00BBGGRR
  outlineColor: string
  backColor: string
  borderStyle: number
  outline: number
  shadow: number
  alignment: number // ASS alignment (2 = bottom center, 8 = top center, 5 = middle)
  marginL: number
  marginR: number
  marginV: number
}

export interface RenderRecipe {
  captionStyle: {
    enabled: boolean
    preset: string
    template: string
    font: string
    size: number
    color: string
    highlight: string
    animation: string
    position: string
    align: string
    x: number
    y: number
    bg: string
    bgOpacity: number
  }
  subtitleStyle: AssSubtitleStyle
  captionMask: {
    maskTop: number
    maskBottom: number
    maskBlur: number
    removal?: {
      on: boolean
      x: number
      y: number
      w: number
      h: number
      amount: number
    }
  }
  captionOverlay?: {
    text: string
    x: number
    y: number
    size: number
    color: string
    bg: string
    bgOpacity: number
    align: string
    font: string
  }
  effects: {
    blur: boolean
    blurAmount: number
    scale: number
    mirror: boolean
    filter: string
    filterStrength: number
    filterCss: string
  }
}

/**
 * Converts standard CSS hex color (#RRGGBB) to ASS color (&HAABBGGRR)
 */
export function hexToAssColor(hex: string, alpha = 0): string {
  const clean = hex.replace('#', '')
  let r = 'FF'
  let g = 'FF'
  let b = 'FF'

  if (clean.length === 6) {
    r = clean.substring(0, 2)
    g = clean.substring(2, 4)
    b = clean.substring(4, 6)
  } else if (clean.length === 3) {
    r = clean[0] + clean[0]
    g = clean[1] + clean[1]
    b = clean[2] + clean[2]
  }

  // Alpha in ASS is inverted: 00 = fully opaque, FF = fully transparent
  const aHex = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()

  return `&H${aHex}${b.toUpperCase()}${g.toUpperCase()}${r.toUpperCase()}`
}

export function createRenderRecipe(style: CaptionStyle, showSubtitles = true): RenderRecipe {
  const assAlignment = style.position === 'top' ? 8 : style.position === 'middle' ? 5 : 2
  const marginV = style.position === 'top' ? 120 : style.position === 'middle' ? 0 : 200

  const subtitleStyle: AssSubtitleStyle = {
    fontName: style.font || 'Sora',
    fontSize: Math.round(style.size * 1.8), // Scale for 1080x1920 ASS coordinates
    primaryColor: hexToAssColor(style.color, 0),
    highlightColor: hexToAssColor(style.highlight, 0),
    outlineColor: hexToAssColor(style.preset === 'neon' ? style.highlight : '#000000', 0),
    backColor: hexToAssColor(style.bg || '#000000', 1 - style.bgOpacity),
    borderStyle: style.preset === 'box' ? 3 : 1,
    outline: style.preset === 'outline' || style.preset === 'pop' ? 4 : 2,
    shadow: style.preset === 'shadow' ? 4 : style.preset === 'neon' ? 6 : 1,
    alignment: assAlignment,
    marginL: 40,
    marginR: 40,
    marginV
  }

  return {
    captionStyle: {
      enabled: showSubtitles && style.enabled,
      preset: style.preset,
      template: style.template,
      font: style.font,
      size: style.size,
      color: style.color,
      highlight: style.highlight,
      animation: style.animation,
      position: style.position,
      align: style.align,
      x: style.x,
      y: style.y,
      bg: style.bg,
      bgOpacity: style.bgOpacity
    },
    subtitleStyle,
    captionMask: {
      maskTop: style.maskTop || 0,
      maskBottom: style.maskBottom || 0,
      maskBlur: style.maskBlur || 20,
      removal: style.removal
    },
    captionOverlay: style.overlay?.text?.trim() ? style.overlay : undefined,
    effects: {
      blur: style.blur || false,
      blurAmount: style.blurAmount || 24,
      scale: style.scale || 1,
      mirror: style.mirror || false,
      filter: style.filter || 'none',
      filterStrength: style.filterStrength ?? 1,
      filterCss: filterCss(style.filter, style.filterStrength)
    }
  }
}
