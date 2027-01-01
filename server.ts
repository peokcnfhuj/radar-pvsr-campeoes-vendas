import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ServiceError,
  fetchBestsellers,
  searchCheapestListings,
} from './src/server/radarService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'radar-pvsr' });
  });

  app.post('/api/bestsellers', async (req, res) => {
    try {
      const categoryId =
        typeof req.body?.categoryId === 'string' ? req.body.categoryId.slice(0, 60) : undefined;
      const storeUrl =
        typeof req.body?.storeUrl === 'string' ? req.body.storeUrl.slice(0, 500) : undefined;

      const data = await fetchBestsellers({ categoryId, storeUrl });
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

      const data = await searchCheapestListings({ query, storeUrl });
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
