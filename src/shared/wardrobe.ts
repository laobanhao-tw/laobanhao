export const cuts = [
  'short',
  'long',
  'bun',
  'pony',
  'curls',
  'bald',
  'cap',
  'bob',
  'spikes',
  'twins',
  'sweep',
  'puffs',
]
export const colors = ['#352b36', '#704033', '#b76537', '#e8ac55', '#605561', '#ad5082', '#397e88', '#7756ac']
export const outfits = ['shirt', 'hoodie', 'blazer', 'apron', 'dress']
const combinations = cuts.length * colors.length * outfits.length

// A permutation of the wardrobe makes every combination reachable in a bounded search.
export function wardrobe(seed: number) {
  return (((seed >>> 0) % combinations) * 137) % combinations
}
export function freshSeed(used: number[], start = Math.floor(Math.random() * 1e8)) {
  const taken = new Set(used.map(wardrobe))
  for (let i = 0; i < combinations; i++) {
    if (!taken.has(wardrobe(start + i))) return start + i
  }
  return start
}
