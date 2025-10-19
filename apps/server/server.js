import express from 'express'; // or const express = require('express');
import path from 'path';
const app = express();
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.join(path.dirname(__filename), '..');

app.use(express.static('../client/dist'));

app.get('/api/v1/test', (_req,res) => {
    res.json(
        {'test':1}
    )
});

app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'client/dist', 'index.html'));
});

app.listen(3000, () => {
  console.log('Listening on port 3000');
});
