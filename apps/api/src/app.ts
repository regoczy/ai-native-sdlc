import type { INestApplication } from '@nestjs/common';

/**
 * Applies the settings shared by the running application and the tests.
 *
 * @remarks
 * The tests call it too, so that they see the same routes as a client.
 */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
}
