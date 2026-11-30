// 确定性伪随机数：mulberry32 + 字符串/整数哈希
// 同种子下序列完全一致，保证草案可字节级复现。

/** 32 位整数哈希（字符串 → uint32），fnv-1a 变体 */
export function hashSeed(input: number | string): number {
  let h = 0x811c9dc5;
  const s = String(input);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 可复制的随机流状态 */
export interface Rng {
  /** 返回 [0, 1) */
  next(): number;
  /** [min, max) 浮点 */
  range(min: number, max: number): number;
  /** [min, max] 闭区间整数 */
  int(min: number, max: number): number;
  /** 从数组中取一项 */
  pick<T>(arr: readonly T[]): T;
  /** 当前状态（uint32），用于断点续算与校验 */
  state(): number;
}

export function makeRng(seed: number | string): Rng {
  let a = hashSeed(seed);
  const next = (): number => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    state: () => a >>> 0,
  };
}

/**
 * 带计数的确定性抖动：同一 (seed, salt, index) 永远得到同一结果。
 * 用于"只重生成未锁定站"——已存在的索引取到的值与全量重算完全一致。
 */
export function deterministicJitter(seed: number, salt: string, index: number): number {
  return makeRng(`${seed}::${salt}::${index}`).next();
}
