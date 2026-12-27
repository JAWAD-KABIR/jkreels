import { MORE_NICHES } from './scriptNiches'

export { COMMENT_CTAS, FOLLOWER_BETS, TURN_PHRASES } from './scriptCtas'
export type { CtaPattern } from './scriptCtas'

export interface StoryFormula {
  id: string
  label: string
  hook: string
  skeleton: string
  needsOtherPerson: boolean
}

export const STORY_FORMULAS: StoryFormula[] = [
  {
    id: 'unfinished',
    label: 'Unfinished Business',
    hook: 'Open with the person, animal, or item arriving half-finished after someone else walked away, anchored by one concrete number and an unexplained reason why they quit.',
    skeleton:
      '1. Reveal the abandoned state left by the previous person. 2. Show who brought it in and what they quietly hope for. 3. Expose the hidden damage the first person caused or feared. 4. Work through the risky fix while dropping a mid-video question for viewers. 5. Hit the tightest moment where the whole piece could fail. 6. Show the reaction to the save, then twist back to why the first person really stopped and leave an open follow question.',
    needsOtherPerson: true
  },
  {
    id: 'sacrifice',
    label: 'Done For Someone',
    hook: 'Open with a client making an unusual personal sacrifice or effort for someone they care about, with an exact number and the missing reason behind the gesture.',
    skeleton:
      '1. Introduce the person doing something tough for someone they love. 2. Share one odd detail or short quoted client line that hints at the relationship. 3. Reveal the technical obstacle that threatens the deadline or result. 4. Frame the risky steps as stakes rather than chores, placing the comment ask near the middle. 5. Push through the hardest, most nerve-wracking step. 6. Capture the emotional reaction, drop the quiet twist about who it was really for, and end on a follow question.',
    needsOtherPerson: true
  },
  {
    id: 'regret',
    label: 'Erase The Past',
    hook: 'Open with an owner wanting every trace of an old version wiped clean, pairing an exact timeframe or count with the unspoken personal reason they cannot stand looking at it anymore.',
    skeleton:
      '1. Introduce the owner who wants the old state completely gone. 2. Reveal a telling clue about what the old version reminds them of. 3. Expose the stubborn flaw underneath that refuses to leave easily. 4. Treat each step as a fight against ruining the base, dropping the comment ask mid-story. 5. Face the irreversible moment where one slip leaves a permanent mark. 6. Show the relief in their reaction, connect the twist to the opening clue, and close with the follow ask.',
    needsOtherPerson: true
  },
  {
    id: 'first_time',
    label: 'First Time Risk',
    hook: 'Open with an unusual subject or job landing on your bench that has a specific number attached, openly admitting the real risk because you have never tackled this exact version before.',
    skeleton:
      '1. Present the rare item, animal, or request and the concrete stake on the line. 2. Explain why you still said yes despite never doing this exact job before. 3. Hit the first unexpected snag that proves the usual method will fail. 4. Improvise under pressure and place the comment ask while the outcome is still uncertain. 5. Reach the make-or-break step where one mistake ruins everything. 6. Deliver the reaction, reveal the twist about what this job unlocked next, and end with the follow ask.',
    needsOtherPerson: false
  },
  {
    id: 'price_order',
    label: 'Odd Order',
    hook: 'Open with a client offering an exact dollar amount for a strange, hyper-specific request, holding back why they would pay that number for something nobody else asks for.',
    skeleton:
      '1. Name the client, the exact price, and the odd request. 2. Drop one peculiar instruction or short client quote that makes zero sense yet. 3. Uncover the hidden complication that makes the price barely worth the risk. 4. Work through the tense middle steps and place the comment ask around the midpoint. 5. Survive the hardest detail where the client would walk if it looked off. 6. Show their reaction, reveal the twist explaining the price and request, and end on a follow ask.',
    needsOtherPerson: true
  },
  {
    id: 'odd_request',
    label: 'One Strange Sentence',
    hook: 'Open with a client dropping one strange short sentence when handing over the job, paired with a visible detail or exact number that makes the sentence sound completely backwards.',
    skeleton:
      '1. Introduce the client and the bizarre one-line request they left you with. 2. Show the visible condition that seems to contradict what they asked. 3. Hit the moment during prep where following their sentence creates a real problem. 4. Push through the dangerous middle work and insert the comment ask. 5. Confront the hardest stage where you almost override their request. 6. Reveal the human or animal reaction, pay off what that sentence actually meant, and close with the follow ask.',
    needsOtherPerson: true
  },
  {
    id: 'impossible',
    label: 'Everyone Said No',
    hook: 'Open with a subject that an exact number of other shops or pros already turned away, leaving the viewer wondering what hidden flaw scared all of them off.',
    skeleton:
      '1. State how many others refused this job and why it looked hopeless. 2. Show the owner who refused to throw it away or give up. 3. Reveal the exact trap inside the work that made every other pro pass. 4. Fight through the fragile recovery steps and place the comment ask mid-job. 5. Hit the point of no return where the piece nearly gives out. 6. Show the disbelief in the reaction, tie the twist back to the shops that said no, and finish with the follow ask.',
    needsOtherPerson: true
  }
]

export interface NicheGuide {
  id: string
  label: string
  keywords: string[]
  role: string
  people: string
  risks: string
  commentAngles: string
  cliffhangers: string
  avoid: string
}

export const NICHE_GUIDES: NicheGuide[] = [
  {
    id: 'grooming',
    label: 'Pet Grooming',
    keywords: [
      'grooming',
      'groomer',
      'dog',
      'dogs',
      'puppy',
      'puppies',
      'poodle',
      'husky',
      'retriever',
      'bulldog',
      'terrier',
      'maltese',
      'pomeranian',
      'doodle',
      'corgi',
      'spaniel',
      'schnauzer',
      'shepherd',
      'dachshund',
      'chihuahua',
      'paw',
      'paws',
      'fur',
      'matted',
      'matting',
      'deshed',
      'deshedding',
      'canine',
      'kennel',
      'leash',
      'whiskers',
      'snout'
    ],
    role: 'patient pet groomer working one-on-one at the grooming table',
    people: 'nervous pet parents, adopters, older owners preparing for a family visit, excited kids waiting outside',
    risks: 'spooking a shy dog, nicking sensitive skin near tight tangles, losing trust mid-bath, running out of calm patience near the face and paws',
    commentAngles: 'guessing the breed or mix, naming the puppy, sharing how long their own dog tolerates bath time, picking fluffy vs tidy trim',
    cliffhangers: 'whether this shy regular walks in wagging next month, the even fluffier sibling booked next week, how the owner reacts on the next appointment',
    avoid: 'illness, neglect, abuse, sedation, blame on the owner'
  },
  {
    id: 'car_detailing',
    label: 'Car Detailing',
    keywords: [
      'detailing',
      'detailer',
      'car',
      'cars',
      'sedan',
      'suv',
      'truck',
      'bumper',
      'hood',
      'fender',
      'windshield',
      'dashboard',
      'upholstery',
      'headlight',
      'headlights',
      'taillight',
      'caliper',
      'rims',
      'alloy',
      'polisher',
      'ceramic',
      'trunk',
      'seatbelt',
      'console',
      'steering',
      'vehicle',
      'convertible',
      'coupe',
      'engine',
      'chassis',
      'grille'
    ],
    role: 'detailer running a shop bay and rescuing neglected or sentimental vehicles',
    people: 'family members inheriting a relative\'s car, first-time teen drivers, proud parents surprising someone, owners selling a longtime daily driver; lean into emotional owner stories',
    risks: 'burning through thin clear coat, permanent staining in seats or carpet, water near electronics, spending double the quoted hours (if a price is used, the price in the hook must be the final price)',
    commentAngles: 'guessing the year or mileage, judging whether the quote was fair, debating keep vs sell after the cleanup, sharing the messiest car they ever drove',
    cliffhangers: 'the next family car waiting in the lot, whether the owner actually keeps it after seeing it clean, the tougher barn-find truck scheduled next',
    avoid: 'changing the price after stating it in the hook, crime scenes, biohazard or medical claims, insulting the owner'
  },
  ...MORE_NICHES
]

/** The niche whose keywords appear most often in the text. */
export function detectNiche(text: string): NicheGuide {
  const words = new Map<string, number>()
  for (const w of text.toLowerCase().match(/[a-z]+/g) || []) words.set(w, (words.get(w) || 0) + 1)
  const hits = (n: NicheGuide): number => n.keywords.reduce((sum, k) => sum + (words.get(k) || 0), 0)
  const general = NICHE_GUIDES[NICHE_GUIDES.length - 1]
  return NICHE_GUIDES.reduce((best, n) => (hits(n) > hits(best) ? n : best), { ...general, keywords: [] as string[] })
}

/** Something not used yet, otherwise whatever was used longest ago. recentIds is newest first. */
export function pickLeastRecent<T extends { id: string }>(pool: T[], recentIds: string[], random: () => number = Math.random): T {
  if (pool.length === 0) throw new Error('nothing to pick from')
  const unused = pool.filter((item) => !recentIds.includes(item.id))
  if (unused.length) return unused[Math.min(unused.length - 1, Math.floor(random() * unused.length))]
  return pool.reduce((a, b) => (recentIds.indexOf(b.id) > recentIds.indexOf(a.id) ? b : a))
}

export interface RecentChoice {
  formulaId?: string
  commentCtaId?: string
  followCtaId?: string
  fullText?: string
}
