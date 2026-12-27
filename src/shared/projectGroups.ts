import { DownloadedClip, ProjectItem } from './types'

/** One press of "Add to Queue". The lead video's record holds the style, script and voice. */
export interface ProjectGroup {
  id: string // same as lead.id
  number: number
  name: string
  lead: ProjectItem
  videos: ProjectItem[]
}

/** Newest project first. */
export function groupProjects(items: ProjectItem[]): ProjectGroup[] {
  const byId = new Map<string, ProjectItem[]>()
  for (const item of items) {
    const id = item.groupId || item.id
    byId.set(id, [...(byId.get(id) || []), item])
  }
  return [...byId.entries()]
    .map(([id, videos]) => {
      const lead = videos.find((v) => v.id === id) || videos[0]
      const number = lead.groupNumber || 0
      return { id: lead.id, number, name: `Project ${number}`, lead, videos }
    })
    .sort((a, b) => b.number - a.number)
}

/** The downloaded videos of one project, ready for Step 2 and the analysis. */
export function groupClips(group: ProjectGroup): DownloadedClip[] {
  const ready = group.videos.filter((v) => v.status === 'ready' && v.sourcePath && v.metadata)
  const openingId = ready.find((v) => v.id === group.lead.openingVideoId)?.id || ready[0]?.id
  return ready.map((v, i) => {
    const saved = v.clips?.[0]
    const duration = v.metadata!.durationSec || 60
    return {
      id: `clip_${v.id}_1`,
      url: v.url,
      title: v.title || `Video ${i + 1}`,
      filePath: v.sourcePath!,
      durationSec: duration,
      width: v.metadata!.width || 1080,
      height: v.metadata!.height || 1920,
      orderIndex: i,
      isOpeningClip: v.id === openingId,
      includeInProject: v.id === openingId || saved?.includeInProject !== false,
      hookStartSec: v.selectedStart || 0,
      hookEndSec: v.selectedEnd || duration,
      thumbnails: saved?.thumbnails || []
    }
  })
}

/** Gives videos saved by older versions a project: links added together belong together. */
export function assignMissingGroups(items: ProjectItem[]): void {
  let next = Math.max(0, ...items.map((i) => i.groupNumber || 0)) + 1
  const loose = items.filter((i) => !i.groupId)
  const times = [...new Set(loose.map((i) => i.createdAt))].sort((a, b) => a - b)
  for (const time of times) {
    const members = loose.filter((i) => i.createdAt === time)
    const edited = members
      .filter((m) => m.manifest)
      .sort((a, b) => b.manifest!.completedAt - a.manifest!.completedAt)[0]
    const lead = edited || members.find((m) => m.status !== 'error') || members[0]
    for (const m of members) Object.assign(m, { groupId: lead.id, groupNumber: next })
    next++
  }
}
