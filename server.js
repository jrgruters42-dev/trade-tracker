const express = require('express');
const path = require('path');

const app = express();
const PORT = 3000;

function setNoCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

// Serve public directory static files with no-cache headers so updates appear immediately
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: setNoCacheHeaders
}));

// Serve root directory static files (icons, manifest, etc.)
app.use(express.static(__dirname, {
  setHeaders: setNoCacheHeaders
}));

// Fallback to index.html for SPA routing
app.use((req, res) => {
  setNoCacheHeaders(res);
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
