export interface ObjectPool<T> {
  acquire(): T;
  release(item: T): void;
  readonly created: number;
  readonly available: number;
}

/** Recycle display objects so a 10k rail does not allocate per scroll. */
export function createPool<T>(
  create: () => T,
  reset?: (item: T) => void,
): ObjectPool<T> {
  const free: T[] = [];
  let created = 0;

  return {
    acquire(): T {
      const item = free.pop();
      if (item !== undefined) return item;
      created += 1;
      return create();
    },
    release(item: T): void {
      reset?.(item);
      free.push(item);
    },
    get created() {
      return created;
    },
    get available() {
      return free.length;
    },
  };
}
