import express from 'express';
import dotenv from 'dotenv';
import { initDatabase } from '../server/db.ts';
import { apiRouter } from '../server/routes.ts';

dotenv.config();

let dbInitialized = false;
function ensureDbInitialized(): void {
  if (!dbInitialized) {
    initDatabase();
    dbInitialized = true;
  }
}

const app = express();

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use((req, res, next) => {
  const allowedOrigin = process.env.CORS_ORIGIN?.trim() || '*';
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  ensureDbInitialized();
  next();
});

app.use('/api', apiRouter);
app.use((req, res, next) => {
  if (!req.url.startsWith('/api')) {
    return apiRouter(req, res, next);
  }
  next();
});

export default app;
