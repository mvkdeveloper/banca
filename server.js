const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;
let DATA_DIR = process.env.BANCA_DATA_DIR || path.join(__dirname, 'data');
let DATA_FILE = path.join(DATA_DIR, 'banca.json');

app.disable('x-powered-by');
app.use((_req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' }); next(); });
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const defaults = () => ({
  config: { bancaInicial: 50, metaDiaria: 50, stopLoss: 60, diaAtual: 1 },
  dias: {},
  atualizadoEm: null
});

function ensureData() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify(defaults(), null, 2));
  } catch (e) {
    // Disco só de leitura (ex.: Vercel): usa a pasta temporária. Os dados lá não são permanentes.
    DATA_DIR = path.join(os.tmpdir(), 'bancapro'); DATA_FILE = path.join(DATA_DIR, 'banca.json');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) {
      let ini = defaults();
      try { ini = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8')); } catch (_) {}
      fs.writeFileSync(DATA_FILE, JSON.stringify(ini, null, 2));
    }
  }
}
function readData() {
  ensureData();
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    // migra o formato antigo automaticamente
    if (!raw.config) raw.config = defaults().config;
    if (!raw.dias) raw.dias = {};
    if (raw.fechamentos) {
      for (const [dia, f] of Object.entries(raw.fechamentos)) {
        raw.dias[dia] = { ...(raw.dias[dia] || {}), fechou: Number(f.valor), atualizadoEm: f.atualizadoEm || null };
      }
      delete raw.fechamentos;
      writeData(raw);
    }
    return raw;
  } catch { return defaults(); }
}
function writeData(data) {
  ensureData();
  data.atualizadoEm = new Date().toISOString();
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DATA_FILE); // escrita atômica: evita arquivo corrompido se o processo cair
}
function n(v, fallback = 0) { const x = Number(v); return Number.isFinite(x) ? x : fallback; }

app.get('/api/banca', (_req, res) => res.json(readData()));

app.put('/api/banca/config', (req, res) => {
  const data = readData();
  data.config = {
    bancaInicial: Math.max(0, n(req.body.bancaInicial, data.config.bancaInicial)),
    metaDiaria: n(req.body.metaDiaria, data.config.metaDiaria),
    stopLoss: Math.max(0, n(req.body.stopLoss, data.config.stopLoss)),
    diaAtual: Math.min(30, Math.max(1, Math.trunc(n(req.body.diaAtual, data.config.diaAtual))))
  };
  writeData(data);
  res.json({ ok: true, data });
});

app.put('/api/banca/dias/:dia', (req, res) => {
  const dia = Number(req.params.dia);
  const fechou = Number(req.body.fechou);
  if (!Number.isInteger(dia) || dia < 1 || dia > 30 || !Number.isFinite(fechou) || fechou < 0) {
    return res.status(400).json({ ok:false, erro:'Dia ou valor de fechamento inválido.' });
  }
  const data = readData();
  const bancaInicialDia = dia === 1 ? data.config.bancaInicial : (data.dias[String(dia - 1)]?.fechou ?? null);
  const lucroReal = bancaInicialDia == null ? null : fechou - bancaInicialDia;
  data.dias[String(dia)] = {
    ...(data.dias[String(dia)] || {}),
    fechou: Math.round(fechou * 100) / 100,
    bancaInicialReal: bancaInicialDia,
    lucroReal: lucroReal == null ? null : Math.round(lucroReal * 100) / 100,
    atualizadoEm: new Date().toISOString()
  };
  data.config.diaAtual = dia;
  writeData(data);
  res.json({ ok:true, data });
});

app.delete('/api/banca/dias/:dia', (req, res) => {
  const dia = Number(req.params.dia), data = readData();
  if (Number.isInteger(dia) && dia >= 1 && dia <= 30) delete data.dias[String(dia)];
  writeData(data); res.json({ ok:true, data });
});

// compatibilidade com a versão anterior
app.get('/api/fechamentos', (_req, res) => res.json(readData()));
app.post('/api/fechamentos', (req, res) => {
  req.params.dia = String(req.body.dia);
  const dia = Number(req.body.dia), fechou = Number(req.body.valor);
  if (!Number.isInteger(dia) || dia < 1 || dia > 30 || !Number.isFinite(fechou) || fechou < 0) return res.status(400).json({ok:false});
  const data = readData();
  const inicio = dia === 1 ? data.config.bancaInicial : (data.dias[String(dia-1)]?.fechou ?? null);
  data.dias[String(dia)] = { fechou, bancaInicialReal: inicio, lucroReal: inicio == null ? null : fechou-inicio, atualizadoEm:new Date().toISOString() };
  data.config.diaAtual = dia; writeData(data); res.json({ok:true,data});
});

app.delete('/api/banca', (_req, res) => { const data = defaults(); writeData(data); res.json({ ok:true, data }); });

// Serve só os arquivos públicos. Antes, a pasta inteira (server.js, data/banca.json) ficava exposta.
// Caminhos escritos por extenso de propósito: a Vercel só empacota arquivos que aparecem literalmente no código.
app.get('/app.js', (_req, res) => res.sendFile(path.join(__dirname, 'app.js')));
app.get('/manifest.webmanifest', (_req, res) => res.sendFile(path.join(__dirname, 'manifest.webmanifest')));
app.get('/icon.svg', (_req, res) => res.sendFile(path.join(__dirname, 'icon.svg')));
app.get('/health', (_req,res) => res.json({status:'ok',app:'BancaPro'}));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

ensureData();
if (require.main === module) app.listen(PORT,'0.0.0.0',()=>console.log(`BancaPro rodando na porta ${PORT}`));
module.exports = app;