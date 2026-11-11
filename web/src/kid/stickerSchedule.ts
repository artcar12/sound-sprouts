/**
 * When kid mode shows a reward sticker (SPEC 10, Rewards; TASK-47).
 *
 * A variable schedule around the child's `reward_every`: scored tries are split into blocks of
 * `every` (tries 1..every, every+1..2*every, ...) and each block gets exactly one sticker at a
 * random position in it, drawn the first time the block is asked about. So the child can't
 * predict the next sticker, yet the rate stays `reward_every` on average:
 *
 * - the gap between two stickers is 1 to 2*every - 1 tries, and every on average;
 * - after n tries there are floor(n / every) stickers, or one more.
 *
 * `every` of 0 or less means stickers are off. `random` returns a number in [0, 1) like
 * Math.random; tests pass a seeded one. A value just below 1 puts each sticker on the block's
 * last try, which is the old fixed every-Nth schedule.
 */
export type StickerSchedule = (n: number) => boolean;

export function stickerSchedule(rewardEvery: number, random: () => number = Math.random): StickerSchedule {
  const every = Math.floor(rewardEvery);
  const positions = new Map<number, number>(); // block index -> try number within it (1..every)
  return (n) => {
    if (!(every >= 1) || n < 1) return false;
    const block = Math.floor((n - 1) / every);
    let at = positions.get(block);
    if (at === undefined) {
      at = 1 + Math.min(every - 1, Math.floor(random() * every));
      positions.set(block, at);
    }
    return n === block * every + at;
  };
}
