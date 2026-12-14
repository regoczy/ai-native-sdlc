import type { INestApplication } from '@nestjs/common';

// Settings shared by the running application and the tests, so that the tests
// see the same routes as a client.
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
}
