/** What the helper reports: a button's id, or "answer" with the typed text. */
export interface HelperEvent {
  readonly card: string;
  readonly action: string;
  readonly text: string | null;
}

export interface NeedsYouHelper {
  /** Shows a card, or hides the one on screen. False when the helper did not take it. */
  readonly show: (card: object | null) => Promise<boolean>;
  readonly stop: () => void;
}

const START_TIMEOUT_MS = 20_000;
const START_RETRY_MS = 150;
const REQUEST_TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function randomKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Starts the card program and connects to it, or resolves to null. `launch` runs the program with
 * the given environment, which carries a fresh key, and `onDown` fires if the program goes away.
 */
export async function startNeedsYouHelper(input: {
  readonly launch: (env: Record<string, string>) => Promise<boolean>;
  readonly launched: () => void;
  readonly onEvent: (event: HelperEvent | null) => void;
  readonly onDown: () => void;
  readonly signal: AbortSignal;
}): Promise<NeedsYouHelper | null> {
  const port = 20_000 + (crypto.getRandomValues(new Uint16Array(1))[0]! % 20_000);
  const key = randomKey();
  const base = `http://127.0.0.1:${port}`;
  const closed = new AbortController();
  const call = async (path: string, body?: string, init?: RequestInit) => {
    const response = await fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "x-card-key": key, "content-type": "application/json" },
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
    });
    if (!response.ok) throw new Error(`Card helper answered ${response.status}`);
    return response;
  };
  const quit = () => {
    if (closed.signal.aborted) return;
    closed.abort();
    window.removeEventListener("pagehide", quit);
    // Left alone the helper ends by itself, so a lost request only delays it.
    void call("/quit", "{}", { keepalive: true }).catch(() => undefined);
  };
  const reach = async () => {
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline && !input.signal.aborted) {
      try {
        await call("/card", "null");
        return true;
      } catch {
        await sleep(START_RETRY_MS);
      }
    }
    return false;
  };
  const ready =
    (await input.launch({
      T3_CARD_PORT: String(port),
      T3_CARD_KEY: key,
      T3_CARD_ORIGIN: window.location.origin,
    })) && (await reach());
  input.launched();
  if (!ready || input.signal.aborted) {
    quit();
    return null;
  }
  input.signal.addEventListener("abort", quit, { once: true });
  window.addEventListener("pagehide", quit);
  const listen = async () => {
    while (!closed.signal.aborted) {
      try {
        const event = (await (await call("/events")).json()) as HelperEvent | null;
        if (!closed.signal.aborted) input.onEvent(event);
      } catch {
        if (closed.signal.aborted) return;
        quit();
        input.onDown();
        return;
      }
    }
  };
  void listen();
  return {
    show: (card) =>
      call("/card", JSON.stringify(card)).then(
        () => true,
        () => false,
      ),
    stop: quit,
  };
}
