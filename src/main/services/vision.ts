import { settingsManager } from './settings'
import { callJsonLlm } from './llmClient'
import { CaptionDetectResult } from '../../shared/types'

/** Converts a 0-1000 [ymin,xmin,ymax,xmax] box to a padded, normalized rectangle. */
export function boxToArea(json: any): CaptionDetectResult {
  if (!json?.found || !Array.isArray(json.box_2d) || json.box_2d.length < 4) return { found: false }
  const [ymin, xmin, ymax, xmax] = json.box_2d.map((v: any) => Number(v) / 1000)
  if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) return { found: false }

  const x = Math.max(0, xmin - 0.015)
  const y = Math.max(0, ymin - 0.015)
  const w = Math.min(1, xmax + 0.015) - x
  const h = Math.min(1, ymax + 0.015) - y
  if (w < 0.02 || h < 0.01) return { found: false }

  const r = (n: number): number => Math.round(n * 1000) / 1000
  return { found: true, x: r(x), y: r(y), w: r(w), h: r(h) }
}

export const visionManager = {
  async detectCaptionArea(imageDataUrl: string): Promise<CaptionDetectResult> {
    try {
      const settings = settingsManager.getSettings()
      // Uses the configured key's own endpoint. This used to send every key to api.openai.com.
      const { data } = await callJsonLlm<CaptionDetectResult>({
        settings,
        job: 'vision',
        temperature: 0.1,
        imageDetail: 'high',
        imagesBase64Jpeg: [imageDataUrl.replace(/^data:image\/\w+;base64,/, '')],
        system:
          'You are an object detector. Locate burned-in subtitles / captions / on-screen text lines in this 9:16 video frame. Ignore logos, watermarks in corners and objects that are not text. Reply ONLY with JSON: {"found": boolean, "box_2d": [ymin,xmin,ymax,xmax]} with integers normalised 0-1000 to the image height/width, tightly covering ALL caption text lines.',
        user: 'Detect the caption text and return box_2d.',
        parse: boxToArea
      })
      return data
    } catch (err: any) {
      return { found: false, error: err?.message || 'Vision detection request failed' }
    }
  }
}
