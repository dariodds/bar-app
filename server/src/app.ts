import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { prisma } from './db';
import { HttpError } from './http';
import { registerRoutes } from './routes';

export async function buildApp() {
  const app = Fastify({ logger: true });

  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.message, details: err.details });
    }
    req.log.error(err);
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    return reply.code(status).send({ error: status === 500 ? 'Internal error' : String(err) });
  });

  await registerRoutes(app);

  // Serve the built React app (copied to WEB_DIR in the Docker image)
  const webDir = process.env.WEB_DIR ?? path.join(process.cwd(), 'public');
  if (fs.existsSync(path.join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDir });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html'); // single-page app fallback
    });
  } else {
    app.log.warn(`No web build found in ${webDir}: only the API is served`);
  }

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });
  return app;
}
