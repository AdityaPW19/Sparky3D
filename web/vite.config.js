import fs from 'node:fs';
import path from 'node:path';

// dev-only: POST /__save?name=x.png with a PNG data URL body -> ../review/P6/x.png (used for automated visual checks)
const saveShots = {
  name: 'save-shots',
  configureServer(server) {
    server.middlewares.use('/__save', (req, res) => {
      let body = ''; req.on('data', c => { body += c; });
      req.on('end', () => {
        const name = new URL(req.url, 'http://x').searchParams.get('name').replace(/[^\w.-]/g, '');
        const dir = path.resolve(process.cwd(), '../review/P6'); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name), Buffer.from(body.split(',')[1], 'base64'));
        res.end('ok');
      });
    });
  },
};

export default { base: './', plugins: [saveShots], preview: { host: true, port: 4173 }, build: { target: 'esnext', chunkSizeWarningLimit: 2000 }, server: { host: true } };
