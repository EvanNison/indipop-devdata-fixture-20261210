const http = require('node:http');

async function main() {
  if (!['', '0'].includes(process.env.REPLIT_DEPLOYMENT ?? '')) {
    throw new Error('The fixture must run in development.');
  }

  const connection = new URL(process.env.DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(connection.protocol) ||
      !['helium', '127.0.0.1'].includes(connection.hostname) ||
      connection.searchParams.has('host') || connection.searchParams.has('hostaddr')) {
    throw new Error('The fixture needs a development or loopback database.');
  }

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: connection.href, connectionTimeoutMillis: 3000 });
  if (process.argv.includes('--seed')) {
    try {
      await pool.query('CREATE TABLE IF NOT EXISTS indipop_demo (label text PRIMARY KEY)');
      await pool.query(
        'INSERT INTO indipop_demo (label) VALUES ($1), ($2) ON CONFLICT DO NOTHING',
        ['Sample family A', 'Sample family B'],
      );
    } finally {
      await pool.end();
    }
    return;
  }

  http.createServer(async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/rows' && req.method === 'GET') {
        const { rows } = await pool.query('SELECT label FROM indipop_demo ORDER BY label');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(rows));
      } else if (url.pathname === '/api/rows' && req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 4096) throw new Error('Request too long');
        }
        const label = new URLSearchParams(raw).get('label')?.trim();
        if (!label || label.length > 80) throw new Error('Invalid label');
        await pool.query('INSERT INTO indipop_demo (label) VALUES ($1)', [label]);
        res.writeHead(303, { Location: '/' }).end();
      } else if (url.pathname === '/' && req.method === 'GET') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><meta name="viewport" content="width=device-width">
<h1>Indipop test data</h1><ul id="rows"></ul>
<form action="/api/rows" method="post">
<label>Sample name <input name="label" required maxlength="80"></label>
<button>Add sample</button></form>
<p id="error" role="status"></p>
<script>
fetch('/api/rows').then(response => {
  if (!response.ok) throw new Error();
  return response.json();
}).then(rows => {
  document.querySelector('#rows').replaceChildren(...rows.map(row => {
    const item = document.createElement('li');
    item.textContent = row.label;
    return item;
  }));
}).catch(() => { document.querySelector('#error').textContent = 'Sample rows unavailable.'; });
</script>`);
      } else {
        res.writeHead(404).end('Not found');
      }
    } catch {
      res.writeHead(500).end('The fixture could not finish that action.');
    }
  }).listen(Number(process.env.PORT) || 3000, process.env.HOST || '0.0.0.0');
}

main().catch(() => {
  console.error('The development fixture could not start.');
  process.exitCode = 1;
});
