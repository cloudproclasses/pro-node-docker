// Used by the Docker HEALTHCHECK so the runtime image needs no curl/wget.
import http from 'node:http';

const port = Number(process.env.PORT ?? 3000);

const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 3_000 }, (res) => {
  res.resume();
  process.exit(res.statusCode === 200 ? 0 : 1);
});

req.on('timeout', () => {
  req.destroy();
  process.exit(1);
});
req.on('error', () => process.exit(1));
