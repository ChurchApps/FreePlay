const TIMEOUT_MS = 30 * 1000;

type Watch = { failed: boolean };

const watches = new Set<Watch>();
let watching = false;

const isDown = (status: number) => status >= 500 || status === 408 || status === 429;

function watchFetch() {
  if (watching) return;
  watching = true;
  const realFetch = globalThis.fetch;
  const noteFailure = () => watches.forEach(w => { w.failed = true; });
  globalThis.fetch = async (...args: Parameters<typeof fetch>) => {
    try {
      const response = await realFetch(...args);
      if (isDown(response.status)) noteFailure();
      return response;
    } catch (error) {
      noteFailure();
      throw error;
    }
  };
}

// content-providers returns the same empty result for a provider that is down as for an empty folder, so watch the
// requests it makes to tell the two apart.
export class ProviderReach {
  static async watch<T>(work: () => Promise<T>): Promise<{ result: T | null; unreachable: boolean }> {
    watchFetch();
    const watch: Watch = { failed: false };
    watches.add(watch);
    let timer: NodeJS.Timeout;
    let result: T | null = null;
    try {
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The provider did not answer")), TIMEOUT_MS); });
      result = await Promise.race([work(), timeout]);
    } catch (error) {
      console.log("[ProviderReach]", error);
      watch.failed = true;
    } finally {
      clearTimeout(timer);
      watches.delete(watch);
    }
    const empty = !result || (Array.isArray(result) && result.length === 0);
    return { result, unreachable: empty && watch.failed };
  }
}
