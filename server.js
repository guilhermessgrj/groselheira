// Soundboard local — sem dependências. Rode: node server.js
const http = require('http');
const https = require('https');
const net = require('net');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const SOUNDS_DIR = path.join(ROOT, 'sounds');
const DB_FILE = path.join(ROOT, 'sounds.json');
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB por arquivo
const ALLOWED = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.webm': 'audio/webm' };
// Só quem está no próprio PC pode apagar sons (evita trollagem na rede). Mude para true para liberar.
const ALLOW_REMOTE_DELETE = process.env.ALLOW_REMOTE_DELETE === '1';

fs.mkdirSync(SOUNDS_DIR, { recursive: true });
let db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : [];
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)), 200);
}

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899'];
const EMOJIS = ['😂', '🔥', '💀', '😮', '👏', '😭', '🤮'];
const PEAKS = 48; // barras da onda de áudio

// Cada navegador manda um id aleatório (cabeçalho X-Client) para contar curtidas e reações uma vez por pessoa.
function clientId(req) {
  const c = String(req.headers['x-client'] || '');
  return /^[a-zA-Z0-9-]{8,64}$/.test(c) ? c : null;
}
// Versão pública de um som: contagens + o que este cliente marcou (sem expor os ids dos outros).
function view(s, me) {
  const reactions = {};
  for (const e of EMOJIS) { const l = s.reactions?.[e] || []; if (l.length) reactions[e] = { n: l.length, mine: !!me && l.includes(me) }; }
  return { id: s.id, name: s.name, file: s.file, plays: s.plays, created: s.created, peaks: s.peaks || null, duration: s.duration || null,
           likes: (s.likes || []).length, liked: !!me && (s.likes || []).includes(me), reactions };
}
function readJSON(req, res, cb) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 8192) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(body || '{}')); } catch { json(res, 400, { error: 'JSON inválido' }); } });
}
function toggle(list, me, on) {
  const has = list.includes(me);
  if (on && !has) list.push(me);
  if (!on && has) list.splice(list.indexOf(me), 1);
}

function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const me = clientId(req);

  // Lista de sons
  if (req.method === 'GET' && p === '/api/sounds') {
    return json(res, 200, { sounds: db.map(s => view(s, me)), emojis: EMOJIS, canDelete: ALLOW_REMOTE_DELETE || isLocal(req) });
  }

  // Curtir / descurtir: { on: true|false }
  let lm = p.match(/^\/api\/sounds\/([a-f0-9]+)\/like$/);
  if (req.method === 'POST' && lm) {
    const s = db.find(x => x.id === lm[1]);
    if (!s) return json(res, 404, { error: 'Não encontrado' });
    if (!me) return json(res, 400, { error: 'Cliente sem identificação' });
    return readJSON(req, res, b => { s.likes ||= []; toggle(s.likes, me, !!b.on); save(); json(res, 200, view(s, me)); });
  }

  // Reagir com emoji: { emoji: '🔥', on: true|false }
  lm = p.match(/^\/api\/sounds\/([a-f0-9]+)\/react$/);
  if (req.method === 'POST' && lm) {
    const s = db.find(x => x.id === lm[1]);
    if (!s) return json(res, 404, { error: 'Não encontrado' });
    if (!me) return json(res, 400, { error: 'Cliente sem identificação' });
    return readJSON(req, res, b => {
      if (!EMOJIS.includes(b.emoji)) return json(res, 400, { error: 'Emoji não permitido' });
      s.reactions ||= {}; s.reactions[b.emoji] ||= [];
      toggle(s.reactions[b.emoji], me, !!b.on);
      if (!s.reactions[b.emoji].length) delete s.reactions[b.emoji];
      save(); json(res, 200, view(s, me));
    });
  }

  // Onda de áudio: o primeiro navegador que decodifica o som manda os picos; fica salvo para todos.
  lm = p.match(/^\/api\/sounds\/([a-f0-9]+)\/peaks$/);
  if (req.method === 'POST' && lm) {
    const s = db.find(x => x.id === lm[1]);
    if (!s) return json(res, 404, { error: 'Não encontrado' });
    return readJSON(req, res, b => {
      const pk = b.peaks;
      if (!Array.isArray(pk) || pk.length !== PEAKS || !pk.every(v => typeof v === 'number' && v >= 0 && v <= 1))
        return json(res, 400, { error: 'Picos inválidos' });
      if (!s.peaks) s.peaks = pk.map(v => Math.round(v * 100) / 100);
      if (!s.duration && typeof b.duration === 'number' && b.duration > 0 && b.duration < 3600) s.duration = Math.round(b.duration * 100) / 100;
      save();
      json(res, 200, { ok: true });
    });
  }

  // Upload: corpo = bytes do arquivo, ?name=Nome&ext=.mp3
  if (req.method === 'POST' && p === '/api/upload') {
    const name = (url.searchParams.get('name') || '').trim().slice(0, 60);
    const ext = (url.searchParams.get('ext') || '').toLowerCase();
    if (!name) return json(res, 400, { error: 'Dê um nome ao som.' });
    if (!ALLOWED[ext]) return json(res, 400, { error: 'Formato não suportado (use mp3, wav, ogg, m4a, webm).' });
    const chunks = []; let size = 0; let aborted = false;
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BYTES) { aborted = true; json(res, 413, { error: 'Arquivo maior que 10 MB.' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      if (!size) return json(res, 400, { error: 'Arquivo vazio.' });
      const id = crypto.randomBytes(6).toString('hex');
      const file = id + ext;
      fs.writeFileSync(path.join(SOUNDS_DIR, file), Buffer.concat(chunks));
      const sound = { id, name, file, plays: 0, color: COLORS[db.length % COLORS.length], created: Date.now(), likes: [], reactions: {} };
      db.unshift(sound); save();
      json(res, 201, view(sound, me));
    });
    return;
  }

  // Contador de reproduções
  let m = p.match(/^\/api\/sounds\/([a-f0-9]+)\/play$/);  if (req.method === 'POST' && m) {
    const s = db.find(x => x.id === m[1]);
    if (!s) return json(res, 404, { error: 'Não encontrado' });
    s.plays++; save();
    return json(res, 200, { plays: s.plays });
  }

  // Apagar
  m = p.match(/^\/api\/sounds\/([a-f0-9]+)$/);
  if (req.method === 'DELETE' && m) {
    if (!ALLOW_REMOTE_DELETE && !isLocal(req)) return json(res, 403, { error: 'Só o dono do PC pode apagar.' });
    const i = db.findIndex(x => x.id === m[1]);
    if (i < 0) return json(res, 404, { error: 'Não encontrado' });
    const [s] = db.splice(i, 1); save();
    fs.rm(path.join(SOUNDS_DIR, s.file), () => {});
    return json(res, 200, { ok: true });
  }

  // Arquivos de áudio
  m = p.match(/^\/sounds\/([a-f0-9]+\.[a-z0-9]+)$/);
  if (req.method === 'GET' && m) {
    const fp = path.join(SOUNDS_DIR, m[1]);
    const type = ALLOWED[path.extname(fp)];
    if (!type || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(fp).size;
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000' };
    // Suporte a Range: necessário para pular para um ponto do áudio clicando na onda.
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      let start = r[1] ? +r[1] : size - +r[2];
      let end = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
      if (start < 0) start = 0;
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      return fs.createReadStream(fp, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...base, 'Content-Length': size });
    return fs.createReadStream(fp).pipe(res);
  }

  // Página
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(path.join(ROOT, 'index.html')).pipe(res);
  }

  res.writeHead(404); res.end('Not found');
}

// ===== HTTPS =====
// O navegador só libera o microfone em HTTPS (ou em localhost). Por isso o servidor gera um
// certificado autoassinado para os IPs deste PC e atende HTTP e HTTPS na mesma porta.
const CERT_DIR = path.join(ROOT, 'certs');
const KEY_FILE = path.join(CERT_DIR, 'key.pem');
const CERT_FILE = path.join(CERT_DIR, 'cert.pem');
const IPS_FILE = path.join(CERT_DIR, 'ips.txt');

function lanIPs() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  return ips;
}
function findOpenSSL() {
  const candidates = ['openssl', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'];
  for (const c of candidates) {
    try { execFileSync(c, ['version'], { stdio: 'ignore' }); return c; } catch {}
  }
  return null;
}
function ensureCert() {
  const ips = lanIPs();
  const have = fs.existsSync(KEY_FILE) && fs.existsSync(CERT_FILE);
  const known = fs.existsSync(IPS_FILE) ? fs.readFileSync(IPS_FILE, 'utf8').split(',') : [];
  if (have && ips.every(ip => known.includes(ip))) return true; // certificado já cobre os IPs atuais
  const openssl = findOpenSSL();
  if (!openssl) {
    if (have) return true;
    console.warn('Aviso: openssl não encontrado; sem HTTPS a gravação pelo celular não funciona.');
    return false;
  }
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const all = [...new Set([...known.filter(Boolean), ...ips])];
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...all.map(ip => 'IP:' + ip)].join(',');
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '3650',
    '-keyout', KEY_FILE, '-out', CERT_FILE, '-subj', '/CN=Groselheira', '-addext', 'subjectAltName=' + san], { stdio: 'ignore' });
  fs.writeFileSync(IPS_FILE, all.join(','));
  console.log('Certificado HTTPS gerado para: ' + all.join(', '));
  return true;
}

const hasTLS = ensureCert();
const httpServer = http.createServer((req, res) => {
  // Pela rede, manda para o HTTPS (necessário para o microfone). Em localhost, HTTP já basta.
  if (hasTLS && !isLocal(req)) {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    res.writeHead(301, { Location: `https://${host}:${PORT}${req.url}` });
    return res.end();
  }
  handler(req, res);
});
const httpsServer = hasTLS ? https.createServer({ key: fs.readFileSync(KEY_FILE), cert: fs.readFileSync(CERT_FILE) }, handler) : null;

// Uma porta só: olha o primeiro byte da conexão (0x16 = início de um handshake TLS).
const server = net.createServer(socket => {
  socket.once('data', chunk => {
    socket.pause();
    socket.unshift(chunk);
    (chunk[0] === 0x16 && httpsServer ? httpsServer : httpServer).emit('connection', socket);
    process.nextTick(() => socket.resume());
  });
  socket.on('error', () => {});
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') console.error(`\nA porta ${PORT} já está em uso: o servidor provavelmente já está rodando.\nPara reiniciar, rode parar-servidor.bat e depois inicie de novo.\n`);
  else console.error(err);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nGroselheira rodando!`);
  console.log(`  Neste PC:   http://localhost:${PORT}`);
  for (const ip of lanIPs()) console.log(`  Na rede:    ${hasTLS ? 'https' : 'http'}://${ip}:${PORT}`);
  if (hasTLS) console.log('\n  No primeiro acesso, o navegador avisa que o certificado não é confiável:\n  toque em "Avançado" e "Continuar". É o certificado do próprio PC.');
  console.log('');
});
