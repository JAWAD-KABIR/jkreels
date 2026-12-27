export type CaptionPreset =
  | 'bold'
  | 'box'
  | 'neon'
  | 'minimal'
  | 'shadow'
  | 'outline'
  | 'pop'
  | 'classic'

export type CaptionAnimation = 'karaoke' | 'word' | 'phrase'
export type CaptionPosition = 'top' | 'middle' | 'bottom' | 'manual'
export type CaptionAlign = 'left' | 'center' | 'right'

export interface CaptionRemoval {
  on: boolean
  x: number // 0 to 1 normalized
  y: number // 0 to 1 normalized
  w: number // 0 to 1 normalized
  h: number // 0 to 1 normalized
  amount: number // blur strength, default 24
}

export interface CaptionOverlay {
  text: string
  x: number // 0 to 1 normalized
  y: number // 0 to 1 normalized
  size: number
  color: string
  bg: string
  bgOpacity: number
  align: CaptionAlign
  font: string
}

export interface CaptionStyle {
  enabled: boolean
  preset: CaptionPreset
  template: string
  font: string
  size: number
  color: string
  highlight: string
  animation: CaptionAnimation
  position: CaptionPosition
  align: CaptionAlign
  x: number // 0 to 1 normalized
  y: number // 0 to 1 normalized
  bg: string
  bgOpacity: number
  blur: boolean
  blurAmount: number
  scale: number
  mirror: boolean
  maskTop: number // 0 to 0.45
  maskBottom: number // 0 to 0.45
  maskBlur: number
  filter: string
  filterStrength: number // 0 to 2, default 1
  removal?: CaptionRemoval
  overlay?: CaptionOverlay
}

export const FONTS = [
  'Sora',
  'Arial',
  'Impact',
  'Georgia',
  'Courier New',
  'Trebuchet MS',
  'Verdana',
  'Comic Sans MS'
] as const

export interface FilterDefinition {
  id: string
  name: string
  css: string
}

export const FILTERS: FilterDefinition[] = [
  { id: 'none', name: 'Original', css: 'none' },
  { id: 'enhance', name: 'Enhance', css: 'contrast(1.12) saturate(1.18) brightness(1.04)' },
  { id: 'hdr', name: 'HDR', css: 'contrast(1.3) saturate(1.35) brightness(1.06)' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(1.6) contrast(1.08)' },
  { id: 'warm', name: 'Warm', css: 'sepia(0.25) saturate(1.2) brightness(1.03)' },
  { id: 'cool', name: 'Cool', css: 'hue-rotate(-12deg) saturate(1.1) brightness(1.02)' },
  { id: 'vintage', name: 'Vintage', css: 'sepia(0.5) contrast(0.95) brightness(0.98)' },
  { id: 'fade', name: 'Fade', css: 'contrast(0.82) brightness(1.1) saturate(0.85)' },
  { id: 'bw', name: 'B&W', css: 'grayscale(1) contrast(1.15)' },
  { id: 'noir', name: 'Noir', css: 'grayscale(1) contrast(1.5) brightness(0.9)' },
  { id: 'sharp', name: 'Sharp', css: 'contrast(1.2) brightness(1.02)' },
  { id: 'glow', name: 'Glow', css: 'brightness(1.15) saturate(1.25) contrast(0.95)' }
]

export function filterCss(id: string, strength = 1): string {
  if (!id || id === 'none' || strength <= 0) return 'none'

  const s = Math.max(0, Math.min(2, strength))

  switch (id) {
    case 'enhance': {
      const c = 1 + 0.12 * s
      const sat = 1 + 0.18 * s
      const b = 1 + 0.04 * s
      return `contrast(${c.toFixed(2)}) saturate(${sat.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'hdr': {
      const c = 1 + 0.3 * s
      const sat = 1 + 0.35 * s
      const b = 1 + 0.06 * s
      return `contrast(${c.toFixed(2)}) saturate(${sat.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'vivid': {
      const sat = 1 + 0.6 * s
      const c = 1 + 0.08 * s
      return `saturate(${sat.toFixed(2)}) contrast(${c.toFixed(2)})`
    }
    case 'warm': {
      const sep = 0.25 * s
      const sat = 1 + 0.2 * s
      const b = 1 + 0.03 * s
      return `sepia(${sep.toFixed(2)}) saturate(${sat.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'cool': {
      const deg = -12 * s
      const sat = 1 + 0.1 * s
      const b = 1 + 0.02 * s
      return `hue-rotate(${deg.toFixed(1)}deg) saturate(${sat.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'vintage': {
      const sep = 0.5 * s
      const c = 1 - 0.05 * s
      const b = 1 - 0.02 * s
      return `sepia(${sep.toFixed(2)}) contrast(${c.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'fade': {
      const c = 1 - 0.18 * s
      const b = 1 + 0.1 * s
      const sat = 1 - 0.15 * s
      return `contrast(${c.toFixed(2)}) brightness(${b.toFixed(2)}) saturate(${sat.toFixed(2)})`
    }
    case 'bw': {
      const g = Math.min(1, 1 * s)
      const c = 1 + 0.15 * s
      return `grayscale(${g.toFixed(2)}) contrast(${c.toFixed(2)})`
    }
    case 'noir': {
      const g = Math.min(1, 1 * s)
      const c = 1 + 0.5 * s
      const b = 1 - 0.1 * s
      return `grayscale(${g.toFixed(2)}) contrast(${c.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'sharp': {
      const c = 1 + 0.2 * s
      const b = 1 + 0.02 * s
      return `contrast(${c.toFixed(2)}) brightness(${b.toFixed(2)})`
    }
    case 'glow': {
      const b = 1 + 0.15 * s
      const sat = 1 + 0.25 * s
      const c = 1 - 0.05 * s
      return `brightness(${b.toFixed(2)}) saturate(${sat.toFixed(2)}) contrast(${c.toFixed(2)})`
    }
    default:
      return 'none'
  }
}

export interface TemplateDefinition {
  id: string
  name: string
  preset: CaptionPreset
  font: string
  color: string
  highlight: string
  animation: CaptionAnimation
  size: number
  bg?: string
  bgOpacity?: number
}

export const TEMPLATES: Record<string, TemplateDefinition> = {
  hormozi: {
    id: 'hormozi',
    name: 'Hormozi Gold',
    preset: 'bold',
    font: 'Impact',
    color: '#FFFFFF',
    highlight: '#FACC15',
    animation: 'karaoke',
    size: 50,
    bg: '#000000',
    bgOpacity: 0
  },
  beast: {
    id: 'beast',
    name: 'MrBeast Green',
    preset: 'pop',
    font: 'Impact',
    color: '#FFFFFF',
    highlight: '#22C55E',
    animation: 'word',
    size: 60,
    bg: '#000000',
    bgOpacity: 0
  },
  neonpink: {
    id: 'neonpink',
    name: 'Neon Pink',
    preset: 'neon',
    font: 'Sora',
    color: '#FFFFFF',
    highlight: '#FF2D95',
    animation: 'karaoke',
    size: 44,
    bg: '#000000',
    bgOpacity: 0
  },
  boxwhite: {
    id: 'boxwhite',
    name: 'Box White',
    preset: 'box',
    font: 'Arial',
    color: '#111111',
    highlight: '#2563EB',
    animation: 'phrase',
    size: 38,
    bg: '#FFFFFF',
    bgOpacity: 0.9
  },
  boxblack: {
    id: 'boxblack',
    name: 'Box Black',
    preset: 'box',
    font: 'Sora',
    color: '#FFFFFF',
    highlight: '#F97316',
    animation: 'karaoke',
    size: 40,
    bg: '#000000',
    bgOpacity: 0.7
  },
  minimal: {
    id: 'minimal',
    name: 'Clean Minimal',
    preset: 'minimal',
    font: 'Verdana',
    color: '#FFFFFF',
    highlight: '#FFFFFF',
    animation: 'phrase',
    size: 34,
    bg: '#000000',
    bgOpacity: 0
  },
  cinema: {
    id: 'cinema',
    name: 'Cinema Classic',
    preset: 'classic',
    font: 'Georgia',
    color: '#F5F5F4',
    highlight: '#FDE68A',
    animation: 'phrase',
    size: 34,
    bg: '#000000',
    bgOpacity: 0
  },
  outline: {
    id: 'outline',
    name: 'Sky Outline',
    preset: 'outline',
    font: 'Trebuchet MS',
    color: '#FFFFFF',
    highlight: '#38BDF8',
    animation: 'word',
    size: 56,
    bg: '#000000',
    bgOpacity: 0
  },
  comic: {
    id: 'comic',
    name: 'Comic Pop',
    preset: 'pop',
    font: 'Comic Sans MS',
    color: '#FDE047',
    highlight: '#EF4444',
    animation: 'word',
    size: 52,
    bg: '#000000',
    bgOpacity: 0
  },
  retro: {
    id: 'retro',
    name: 'Retro Terminal',
    preset: 'shadow',
    font: 'Courier New',
    color: '#FEF3C7',
    highlight: '#FB923C',
    animation: 'karaoke',
    size: 42,
    bg: '#000000',
    bgOpacity: 0
  },
  gamer: {
    id: 'gamer',
    name: 'Gamer Cyan',
    preset: 'neon',
    font: 'Impact',
    color: '#A7F3D0',
    highlight: '#22D3EE',
    animation: 'word',
    size: 54,
    bg: '#000000',
    bgOpacity: 0
  },
  story: {
    id: 'story',
    name: 'Story Purple',
    preset: 'box',
    font: 'Trebuchet MS',
    color: '#FFFFFF',
    highlight: '#A855F7',
    animation: 'karaoke',
    size: 40,
    bg: '#111827',
    bgOpacity: 0.55
  }
}

export const DEFAULT_STYLE: CaptionStyle = {
  enabled: true,
  preset: 'bold',
  template: 'hormozi',
  color: '#FFFFFF',
  highlight: '#22C55E',
  position: 'bottom',
  size: 42,
  font: 'Sora',
  align: 'center',
  x: 0.5,
  y: 0.78,
  bg: '#000000',
  bgOpacity: 0.65,
  blur: false,
  blurAmount: 24,
  scale: 1,
  mirror: false,
  maskTop: 0,
  maskBottom: 0,
  maskBlur: 20,
  filter: 'none',
  filterStrength: 1,
  animation: 'karaoke',
  removal: {
    on: false,
    x: 0.15,
    y: 0.7,
    w: 0.7,
    h: 0.18,
    amount: 24
  },
  overlay: {
    text: '',
    x: 0.5,
    y: 0.15,
    size: 28,
    color: '#FFFFFF',
    bg: '#000000',
    bgOpacity: 0.6,
    align: 'center',
    font: 'Sora'
  }
}
