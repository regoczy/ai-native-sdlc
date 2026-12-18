/**
 * Setup file of the Vitest run of the API: loads the HTTP platform before the
 * tests start.
 *
 * @remarks
 * `TestingModuleBuilder.compile()` of `@nestjs/testing` imports
 * `@nestjs/platform-express`, and with it Express and about 150 CommonJS
 * modules, the first time a spec file calls it. That import ran inside the
 * first test of the file, under the 5 s test timeout, and took about 1 s on
 * its own and over 5 s while other Nx tasks ran in parallel. A setup file is
 * imported before the tests of each file, outside the test timeout, so every
 * test measures only its own work.
 */
import '@nestjs/platform-express';
