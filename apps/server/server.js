import express from 'express'; // or const express = require('express');
import path from 'path';
const app = express();
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.join(path.dirname(__filename), '..');
const dist = path.join(__dirname, "client/dist");
app.use(express.static('../client/dist'));

app.get('/api/v1/test', (_req,res) => {
    res.json(
        {'test':1}
    )
});

app.use(express.static(dist, { index: false }));

app.get('/{*splat}', (_req, res) => {
  console.log("dirname",__dirname);
  res.sendFile(path.join(__dirname, 'client/dist', 'index.html'));
});

app.listen(3000, () => {
  console.log('Listening on port 3000');
});
