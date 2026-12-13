// In-process event bus. Delivery is at most once: events are lost if the process stops, and a
// listener that fails is logged and not retried.

/** Wraps every event. Tenant and actor come from the request that emitted it. */
export type EventEnvelope<T = unknown> = {
  id: string;
  tenantId: string;
  actorId: string;
  occurredAt: string;
  payload: T;
};

/** Whose data a request or listener works with. An event envelope is one too. */
export type Actor = { tenantId: string; actorId: string };

/** Maps event names to payloads. */
export type EventMap = Record<string, unknown>;

/** An event waiting for its transaction to commit. */
export type PendingEvent = { event: string; envelope: EventEnvelope };

export type Logger = { error(message: string, details: Record<string, unknown>): void };

export const consoleLogger: Logger = {
  error: (message, details) => console.error(message, details),
};

type Listener<T> = (envelope: EventEnvelope<T>) => Promise<void>;

export type EventBus<Events extends EventMap> = {
  /** Registers a listener. `name` identifies it in logs. */
  on<E extends keyof Events & string>(event: E, name: string, listener: Listener<Events[E]>): void;
  /**
   * Starts delivering and returns at once, so that listeners cannot delay or fail the request.
   * Called by runInScope after the commit.
   */
  dispatch(events: readonly PendingEvent[]): void;
  /** Resolves when nothing is being delivered: for tests, and before the process exits. */
  idle(): Promise<void>;
};

export function createEventBus<Events extends EventMap>(
  logger: Logger = consoleLogger,
): EventBus<Events> {
  const listeners = new Map<
    string,
    { name: string; run: (envelope: EventEnvelope) => Promise<void> }[]
  >();
  const running = new Set<Promise<void>>();

  const deliver = async (events: readonly PendingEvent[]): Promise<void> => {
    // Events of one request arrive in the order in which they were emitted.
    for (const { event, envelope } of events) {
      await Promise.all(
        (listeners.get(event) ?? []).map(async ({ name, run }) => {
          try {
            // A copy each, so that listeners cannot affect one another.
            await run(structuredClone(envelope));
          } catch (error) {
            const { id, tenantId } = envelope;
            logger.error("Event listener failed", { listener: name, event, id, tenantId, error });
          }
        }),
      );
    }
  };

  return {
    on(event, name, listener) {
      const registered = listeners.get(event) ?? [];
      // The map holds listeners of different events together, which loses the payload type. `event`
      // ties the two together: emit only accepts the payload that Events gives for that name.
      registered.push({ name, run: listener as Listener<unknown> });
      listeners.set(event, registered);
    },
    dispatch(events) {
      if (events.length === 0) return;
      const delivery = deliver([...events]).finally(() => running.delete(delivery));
      running.add(delivery);
    },
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
