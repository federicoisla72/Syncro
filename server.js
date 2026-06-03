const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let config = JSON.parse(fs.readFileSync('./src/config/params.json', 'utf8'));

// --- API ---
app.get('/api/config', (req, res) => res.json(config));

app.post('/api/config', (req, res) => {
  config = deepMerge(config, req.body);
  fs.writeFileSync('./src/config/params.json', JSON.stringify(config, null, 2));
  broadcast({ type: 'config_updated', config });
  res.json({ ok: true, config });
});

app.get('/api/config/reset', (req, res) => {
  const defaultCfg = JSON.parse(fs.readFileSync('./src/config/params.json', 'utf8'));
  res.json(defaultCfg);
});

app.get('/api/event/:id', (req, res) => {
  const ev = config.events[req.params.id];
  if (!ev) return res.status(404).json({ error: 'Event not found' });
  res.json(ev);
});

app.get('/api/simulate/iot', (req, res) => {
  res.json(generateIoTTick(config));
});

app.get('/api/simulate/ai', (req, res) => {
  res.json(generateAITick(config));
});

// --- WebSocket ---
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'config', config }));
  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      if (data.type === 'subscribe') {
        ws.subscriptions = data.modules || [];
      }
    } catch (e) {}
  });
});

function broadcast(msg) {
  const str = JSON.stringify(msg);
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(str); });
}

// --- Simulation loops ---
setInterval(() => {
  broadcast({ type: 'iot_tick', data: generateIoTTick(config) });
}, config.system.updateIntervalMs);

setInterval(() => {
  broadcast({ type: 'ai_tick', data: generateAITick(config) });
}, config.system.updateIntervalMs * 1.25);

setInterval(() => {
  broadcast({ type: 'bi_tick', data: generateBITick(config) });
}, config.system.updateIntervalMs * 3);

// --- Generators ---
function generateIoTTick(cfg) {
  const c = cfg.iot;
  const street = rand(c.streets);
  const sensor = rand(c.sensorTypes);
  const r = Math.random();
  const status = r < c.errorRate ? 'ERR' : r < c.errorRate + c.warnRate ? 'WARN' : 'OK';
  const count = Math.round(20 + Math.random() * 80);
  const speed = Math.round(15 + Math.random() * 45);
  const lat = Math.round(c.latencyMsMin + Math.random() * (c.latencyMsMax - c.latencyMsMin));
  const vpm = Math.round(c.vehiclesPerMinBase + (Math.random() - 0.5) * c.vehiclesPerMinVariance);
  const zones = c.zones.map(z => ({
    name: z.name,
    load: Math.min(100, Math.round(z.baseLoad + (Math.random() * 16 - 8)))
  }));
  return {
    timestamp: new Date().toISOString(),
    street, sensor, count, speed, status, lat, vpm,
    activeSensors: Math.round(c.totalSensors * (0.97 + Math.random() * 0.03)),
    alerts: Math.round(2 + Math.random() * 4),
    zones
  };
}

function generateAITick(cfg) {
  const c = cfg.ai;
  const streets = cfg.iot.streets;
  const actions = [
    `Intersección ${rand(streets)}: verde extendido +${rand(c.greenExtensionSeconds)}s → congestión ↓ ${Math.round(5 + Math.random() * 15)}%`,
    `Corredor ${rand(streets)}: ciclo adaptativo — Q-value: ${(0.6 + Math.random() * 0.35).toFixed(3)}`,
    `Nodo ${rand(streets)}: SATURADO detectado (${Math.round(c.congestionThreshold + Math.random() * 20)}%) → desviar flujo`,
    `Reward episodio: +${(0.5 + Math.random() * 0.5).toFixed(2)} | ε=${c.epsilon.toFixed(3)} | γ=${c.gamma}`,
    `Predicción 15min: ${Math.round(40 + Math.random() * 50)}% prob. congestión en ${rand(streets)}`,
    `Green wave activada: ${rand(streets)} — ${Math.round(3 + Math.random() * 5)} semáforos sincronizados`,
    `Batch update: lr=${c.learningRate} | batch_size=${c.batchSize} | loss: ${(0.01 + Math.random() * 0.04).toFixed(4)}`,
  ];
  return {
    timestamp: new Date().toISOString(),
    action: rand(actions),
    accuracy: Math.round(c.initialAccuracy + (Math.random() - 0.5) * c.accuracyVariance),
    mse: parseFloat((c.initialMSE + (Math.random() - 0.5) * 0.01).toFixed(4)),
    episodes: c.initialEpisodes + Math.round(Math.random() * 10),
    reward: parseFloat((c.initialReward + (Math.random() - 0.5) * c.rewardVariance).toFixed(3)),
    learningRate: c.learningRate,
    epsilon: c.epsilon
  };
}

function generateBITick(cfg) {
  const c = cfg.bi;
  const hour = new Date().getHours();
  const todayVols = c.historicalHourlyBase.map(v =>
    Math.round(v * (1 + (Math.random() - 0.5) * c.todayVariancePct * 2))
  );
  return {
    timestamp: new Date().toISOString(),
    avgWaitSeconds: Math.round(c.avgWaitTimeSeconds * (0.9 + Math.random() * 0.2)),
    congestionReduction: c.congestionReduction,
    accidentReduction: c.accidentReduction,
    co2Tons: c.co2SavedTons,
    historicalHourly: c.historicalHourlyBase,
    todayHourly: todayVols,
    currentHour: hour
  };
}

// --- Utils ---
function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function deepMerge(target, source) {
  const out = { ...target };
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      out[key] = deepMerge(target[key] || {}, source[key]);
    } else {
      out[key] = source[key];
    }
  }
  return out;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════╗`);
  console.log(`  ║  Syncro Dashboard                ║`);
  console.log(`  ║  http://localhost:${PORT}            ║`);
  console.log(`  ║  CABA Traffic Management System  ║`);
  console.log(`  ╚══════════════════════════════════╝\n`);
});
