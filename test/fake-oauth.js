// Те, що в застосунку робить Rust (src-tauri/src/oauth.rs): сервер на 127.0.0.1 для однієї відповіді з потрібним state
const http = require('http');

function fakeOAuth() {
  const slots = new Map();
  return {
    oauthListen: (state) => new Promise((resolve, reject) => {
      let answer;
      const code = new Promise((ok, no) => { answer = { ok, no }; });
      code.catch(() => {});
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        const ours = url.pathname === '/callback' && url.searchParams.get('state') === state;
        res.writeHead(ours ? 200 : 404, { Connection: 'close' });
        res.end();
        if (!ours) return;
        const got = url.searchParams.get('code');
        if (got) answer.ok(got); else answer.no(new Error('cancel'));
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        slots.set(port, { code, stop: () => { answer.no(new Error('stop')); server.close(); server.closeAllConnections(); } });
        resolve(port);
      });
    }),
    oauthCode: (port) => slots.get(port)?.code ?? Promise.reject(new Error('stop')),
    oauthStop: async (port) => { slots.get(port)?.stop(); slots.delete(port); },
  };
}

module.exports = { fakeOAuth };
