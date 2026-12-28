/**
 * Serializes async tasks that share the same key while allowing independent keys to run concurrently.
 */
export function createKeyedQueue() {
  const queues = new Map<string, Promise<unknown>>();

  return function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(key) ?? Promise.resolve();
    const execution = previous.then(task);
    const cleanup = execution
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (queues.get(key) === cleanup) {
          queues.delete(key);
        }
      });
    queues.set(key, cleanup);
    return execution;
  };
}
