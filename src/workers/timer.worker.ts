import { expireMockTestAttempts, recoverMockTestJobs } from "../services/mock-test.service.js";

// Database deadlines and leases survive a restart. Conditional writes allow
// multiple server instances to run this worker safely.
export function initMockTestTimerWorker() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await expireMockTestAttempts();
      await recoverMockTestJobs();
    } catch (error) {
      console.error("Mock test recovery worker failed", error);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 5_000);
  timer.unref();
  return () => clearInterval(timer);
}
