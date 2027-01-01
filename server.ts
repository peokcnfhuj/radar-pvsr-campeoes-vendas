import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ServiceError,
  fetchBestsellers,
  searchCheapestListings,
} from './src/server/radarService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  const ALLOWED_IMAGE_HOSTS = new Set([
    'image.zst.com.br',
    'http2.mlstatic.com',
    'm.media-amazon.com',
    'images-na.ssl-images-amazon.com',
  ]);

  function isAllowedImageHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (ALLOWED_IMAGE_HOSTS.has(lower)) return true;
    return /^[a-z0-9-]+\.mlstatic\.com$/.test(lower);
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'radar-pvsr' });
  });

  app.get('/api/image', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 600) {
      res.status(400).end();
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !isAllowedImageHost(parsed.hostname)
    ) {
      res.status(403).end();
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: { Accept: 'image/*' },
      });

      const contentType = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !contentType.startsWith('image/')) {
        res.status(404).end();
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 1_000_000) {
        res.status(413).end();
        return;
      }

      res.setHeader('Content-Type', contentType.split(';')[0]);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buf);
    } catch {
      res.status(504).end();
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/bestsellers', async (req, res) => {
    try {
      const categoryId =
        typeof req.body?.categoryId === 'string' ? req.body.categoryId.slice(0, 60) : undefined;
      const storeUrl =
        typeof req.body?.storeUrl === 'string' ? req.body.storeUrl.slice(0, 500) : undefined;
      const forceRefresh = req.body?.forceRefresh === true;

      const data = await fetchBestsellers({ categoryId, storeUrl, forceRefresh });
      res.json(data);
    } catch (err) {
      if (err instanceof ServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Error in POST /api/bestsellers:', err);
      res.status(500).json({
        error: 'Erro inesperado ao pesquisar campeões de vendas. Tente novamente.',
      });
    }
  });

  app.post('/api/cheapest', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query : '';
      const storeUrl =
        typeof req.body?.storeUrl === 'string' ? req.body.storeUrl.slice(0, 500) : undefined;
      const forceRefresh = req.body?.forceRefresh === true;

      const data = await searchCheapestListings({ query, storeUrl, forceRefresh });
      res.json(data);
    } catch (err) {
      if (err instanceof ServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Error in POST /api/cheapest:', err);
      res.status(500).json({
        error: 'Erro inesperado ao comparar preços. Tente novamente.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Radar PVSR server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
