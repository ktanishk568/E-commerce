import express from 'express';
import { getConfig } from './src/config/env.js';
import { createApp } from './src/app.js';

// Reference express directly in the root entrypoint for Vercel framework detection.
void express;

const app = createApp();

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  const { port } = getConfig();
  app.listen(port, () => {
    console.log(`E-Commerce API listening on http://localhost:${port}`);
  });
}

export default app;
