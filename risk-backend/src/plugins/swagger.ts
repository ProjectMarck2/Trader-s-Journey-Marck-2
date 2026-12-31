import type { FastifyPluginAsync } from 'fastify';
import { buildOpenApiDocument } from '../docs/openapi';

const SWAGGER_UI_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Trader's Journey – Risk Management API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <noscript>OpenAPI 3.1 JSON specification: <a href="/api/docs/openapi.json">/api/docs/openapi.json</a></noscript>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.addEventListener('DOMContentLoaded', () => {
      if (window.SwaggerUIBundle) {
        window.SwaggerUIBundle({
          url: '/api/docs/openapi.json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          persistAuthorization: false,
        });
      }
    });
  </script>
</body>
</html>`;

/**
 * Serves OpenAPI 3.1 JSON at `/api/docs/openapi.json` and Swagger UI at `/api/docs`.
 * Implemented without adding unverified third-party Zod 4 Fastify plugins so
 * package-lock.json and Fastify 5 compatibility remain clean.
 */
export const swaggerPlugin: FastifyPluginAsync = async (app) => {
  const spec = buildOpenApiDocument();

  app.get('/api/docs/openapi.json', async (_request, reply) => {
    return reply.header('cache-control', 'no-store').send(spec);
  });

  app.get('/api/docs', async (_request, reply) => {
    return reply
      .header('content-security-policy', "default-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; script-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://unpkg.com;")
      .type('text/html; charset=utf-8')
      .send(SWAGGER_UI_HTML);
  });
};
