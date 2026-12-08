const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'public', 'service-worker.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('service worker registration bypasses HTTP cache and checks on foreground/pageshow', () => {
    assert.match(html, /navigator\.serviceWorker\.register\(['"]\.\/service-worker\.js['"],\s*\{\s*updateViaCache:\s*['"]none['"]\s*\}/);
    assert.match(html, /document\.addEventListener\(['"]visibilitychange['"]/);
    assert.match(html, /window\.addEventListener\(['"]pageshow['"]/);
    assert.match(html, /setInterval\(checkForSwUpdate/);
});

test('service worker bypasses browser HTTP cache on install and same-origin app requests', () => {
    assert.match(sw, /cache:\s*['"]reload['"]/);
    assert.match(sw, /cache:\s*['"]no-store['"]/);
    assert.match(sw, /caches\.match\(event\.request,\s*\{\s*ignoreSearch:\s*true\s*\}\)/);
});

test('server sets no-cache headers for static and SPA responses', () => {
    assert.match(serverJs, /Cache-Control['"],\s*['"]no-cache,\s*no-store,\s*must-revalidate['"]/);
});
