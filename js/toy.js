// The toy model used by the "hero", "volume", and "pool" widgets: six answers to "Suggest a birthday gift for a friend."
// It is illustrative, not model output. The answers are three gifts in two wordings each: answers 0 and 1, 2 and 3, and
// 4 and 5 are near-duplicates. p is the answer's probability under a pretend language model. angle (degrees) places the
// answer's unit embedding (cos angle, sin angle) on a plane with two scales: the horizontal one runs from object (180)
// to experience (0), the vertical one from generic (270) to personal (90). The three gifts point about 120 degrees
// apart, so no two answers point in opposite directions.
// data/pool-toy.json is precomputed from these values: change them only together with scripts/precompute_pool.mjs.
export const TOY_PROMPT = 'Suggest a birthday gift for a friend.';
export const TOY_AXES = { left: 'Object', right: 'Experience', bottom: 'Generic', top: 'Personal' };

export const TOY = [
  { id: 'album', gift: 'photo',    text: 'A photo album of your memories together', short: 'Photo album',          p: 0.30, angle: 144 },
  { id: 'book', gift: 'photo',     text: 'A photo book of your time together',      short: 'Photo book',           p: 0.24, angle: 137 },
  { id: 'concert', gift: 'concert',  text: 'Concert tickets for the two of you',      short: 'Concert tickets',      p: 0.18, angle: 17 },
  { id: 'tickets', gift: 'concert',  text: 'Tickets to a concert together',           short: 'Tickets to a concert', p: 0.13, angle: 24 },
  { id: 'card', gift: 'card',     text: 'A gift card for their favorite store',    short: 'Gift card',            p: 0.10, angle: 257 },
  { id: 'voucher', gift: 'card',  text: 'A gift voucher for a store they like',    short: 'Gift voucher',         p: 0.05, angle: 264 },
];

export const TOY_K = 2;

// Unit embedding of an item.
export const phi = (item) => {
  const a = (item.angle * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
};

// Quality kappa = p^(1/T). The quality-scaled embedding has length sqrt(kappa).
export const kappa = (p, T) => Math.pow(p, 1 / T);
