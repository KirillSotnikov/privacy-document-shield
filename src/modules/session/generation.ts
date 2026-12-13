/**
 * Generation guard for stale-result protection (spec §4.1).
 *
 * Every import, reset and cancel calls `next()`. Async work captures the
 * generation it started in and must check `isCurrent(gen)` before touching
 * state, so a late OCR/render callback can never restore data from a previous
 * document or a cancelled run.
 */
export interface GenerationGuard {
  current(): number;
  next(): number;
  isCurrent(gen: number): boolean;
}

export function createGenerationGuard(): GenerationGuard {
  let gen = 0;
  return {
    current: () => gen,
    next: () => ++gen,
    isCurrent: (g) => g === gen,
  };
}
