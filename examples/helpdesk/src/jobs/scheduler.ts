/**
 * Runs a job for every tenant, again and again. It only exists in this process: in production, the
 * scheduler of the platform (cron, for example) calls the endpoint instead. Returns how to stop it.
 */
export function schedule<Tenant>(options: {
  tenants: readonly Tenant[];
  everyMs: number;
  job: (tenant: Tenant) => Promise<void>;
  /** Receives what went wrong. The other tenants still get their turn. */
  report: (tenant: Tenant, error: unknown) => void;
}): () => void {
  const { tenants, everyMs, job, report } = options;
  let isRunning = false;
  const timer = setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    for (const tenant of tenants) {
      try {
        await job(tenant);
      } catch (error) {
        report(tenant, error);
      }
    }
    isRunning = false;
  }, everyMs);
  return () => clearInterval(timer);
}
