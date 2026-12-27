import { JKReelsAPI } from '../renderer/src/types'

declare global {
  interface Window {
    jkreels: JKReelsAPI
  }
}
