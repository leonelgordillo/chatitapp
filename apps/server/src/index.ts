import { buildApp } from './app';
import { configFromEnv } from './config';

try {
  process.loadEnvFile(); // optional .env in the working directory
} catch {
  // no .env file: rely on the real environment
}

const config = configFromEnv();
const app = await buildApp(config);

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
