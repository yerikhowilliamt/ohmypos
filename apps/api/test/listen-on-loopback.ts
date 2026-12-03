import { INestApplication } from '@nestjs/common';

/**
 * Initialises the app and binds it once to 127.0.0.1, so supertest reuses this
 * port. Without it supertest calls `listen(0)` on `::` per request, and macOS
 * can hand out a port another local process holds on 127.0.0.1 — that process
 * then answers the test (DEBT-047, root cause in TASK-153).
 */
export async function listenOnLoopback(app: INestApplication): Promise<void> {
  await app.listen(0, '127.0.0.1');
}
