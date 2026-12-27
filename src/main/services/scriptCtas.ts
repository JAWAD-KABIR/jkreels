export interface CtaPattern {
  id: string
  text: string
}

/** Shapes for the closing comment ask, the last line of every script. The model writes it from the story. */
export const COMMENT_CTAS: CtaPattern[] = [
  { id: 'e01', text: 'WHERE FROM. "Tell me what state you\'re watching from. Comment below."' },
  { id: 'e02', text: 'PREDICTION. One question about what happens next, then "Comment your prediction."' },
  { id: 'e03', text: 'WOULD YOU. "Would you [what this client did] to [their reason]? Let me know in the comments."' },
  { id: 'e04', text: 'PICK A SIDE. "Who was right, [person A] or [person B]? Comment [A] or [B]."' },
  { id: 'e05', text: 'YOUR NUMBER. "How many [thing from the viewer\'s own life] do you have? Comment your number."' },
  { id: 'e06', text: 'KEYWORD. "Comment [one word] if you\'ve ever [small honest thing the story touched]."' },
  { id: 'e07', text: 'RATE IT. "Rate this [result] from one to ten. Comment your number."' },
  { id: 'e08', text: 'YOUR OWN ONE. "What\'s your [dog\'s name, first car, oldest cap...]? Comment it below."' },
  { id: 'e09', text: 'FAIR PRICE. "Was [the price in the story] fair or crazy? Comment below."' },
  { id: 'e10', text: 'WHAT WOULD YOU DO. The real question about the next step, then "Tell me what you\'d do in the comments."' }
]

/**
 * The owner's follower bets: someone in the story doubts this could get followers, and the viewer
 * proves them wrong. Sample lines are the owner's own.
 */
export const FOLLOWER_BETS: CtaPattern[] = [
  { id: 'g01', text: 'NOBODY FOLLOWS A... The doubter says nobody follows a [job] over a [plain thing]. Like: "The owner said nobody follows a groomer over a dog wash. Hit Follow, let\'s hit 25K and prove her wrong."' },
  { id: 'g02', text: 'THE BET. The doubter bets it will not reach a small number. Like: "He bet me this knife wouldn\'t crack 5,000 followers. Follow now, let\'s make him pay up."' },
  { id: 'g03', text: 'LAUGHED AT THE NUMBER. I say a number out loud and they laugh. Like: "She laughed when I said this could hit 10K. Follow now, let\'s make her eat those words."' },
  { id: 'g04', text: 'TOO ORDINARY. The doubter calls it too ordinary, simple or boring to watch. Like: "She told me this boot was too ordinary to go viral. Hit Follow, let\'s hit 20K and show her what ordinary can do."' },
  { id: 'g05', text: 'TOO FAR GONE. The doubter says it is too old or too far gone to matter. Like: "He said this leather was too far gone to matter to anyone. Hit Follow, let\'s hit 15K and show him it mattered to a lot of people."' },
  { id: 'g06', text: 'NOT ENOUGH. The doubter says it is not special, cute or exciting enough. Like: "She said this dog wasn\'t cute enough to bring followers. Follow now, let\'s hit 30K and prove her wrong."' },
  { id: 'g07', text: 'WRONG KIND. The doubter says only some other, flashier thing gets followers. Like: "He said watches don\'t get followers, only cars do. Hit Follow, let\'s hit 15K and settle this."' },
  { id: 'g08', text: 'SEND THE PROOF. Like: "He laughed and said this car would never bring in followers. Hit Follow, let\'s hit 10K and send him the screenshot."' },
  { id: 'g09', text: 'BEAT THE BET. They bet low, we go far past it. Like: "He bet this restoration wouldn\'t hit 5K. Follow now, let\'s make it 15K instead."' },
  { id: 'g10', text: 'NOT A SINGLE ONE. Like: "He said this car wouldn\'t bring in a single follower. Follow now, let\'s hit 20K and settle this."' },
  { id: 'g11', text: 'JUST TO SPITE. The doubter is smug about it. Like: "She bet me nobody would watch a nail fix. Hit Follow, let\'s hit 25K just to spite her."' },
  { id: 'g12', text: 'BORING CONTENT. The doubter insults the video itself. Like: "She called this boring content. Follow now, let\'s hit 20K and prove her wrong."' }
]

export const TURN_PHRASES: string[] = [
  "but there's one problem", 'but there was one problem', "but there's one massive problem", 'but there was one massive problem',
  "here's the twist", "but here's the twist", 'the worst part', 'the hardest part', 'the craziest part', "but that's not even",
  'what happened next', "and that's when", "but there's a catch", 'but there was a catch', 'here was the twist', "here's what nobody",
  "that wasn't even", 'until i looked closer', 'turns out', 'except one thing', "that's when i realized", 'just when i thought',
  'what nobody noticed', 'then it hit me', 'which made things worse', 'only one problem', 'and it gets wilder', 'and i still'
]
