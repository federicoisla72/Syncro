require('dotenv').config();
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { parse } = require('csv-parse');
const cron = require('node-cron');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let config = JSON.parse(fs.readFileSync('./src/config/params.json', 'utf8'));

const sensorsBase = JSON.parse(fs.readFileSync('./src/data/sensors.json', 'utf8'));
let sensorState = sensorsBase.map(s => ({ ...s }));
const sensorsData = sensorState; // alias canónico para simulateSensorTick
console.log(`✓ Sensors: ${sensorsData.length} sensores cargados`);

// --- Capas de datos externos ---
let perfilHistorico = {};
let dataStatus = { ausa: false, tomtom: false, gcba: false };

const trafficPoints = JSON.parse(
  fs.readFileSync('./src/config/traffic_points.json', 'utf8'));
let trafficCache = {};
const TOMTOM_KEY = process.env.TOMTOM_API_KEY;
const GCBA_KEY   = process.env.GCBA_API_KEY;
let incidentesCache = [];

// --- API ---
app.get('/api/config', (req, res) => res.json(config));
app.get('/api/sensors', (req, res) => res.json(sensorState));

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

// --- Endpoints datos externos ---
app.get('/api/data-status', (req, res) => res.json(dataStatus));

app.get('/api/historico/global', (req, res) => {
  const global = {};
  for (let h = 0; h < 24; h++) {
    const vals = Object.values(perfilHistorico).map(p => p[h] || 0).filter(v => v > 0);
    global[h] = vals.length ? Math.round(vals.reduce((a, b) => a + b) / vals.length) : 0;
  }
  res.json({ hora: global, fuente: dataStatus.ausa ? 'AUSA CSV 2025' : 'Fallback' });
});

app.get('/api/historico/:autopista', (req, res) => {
  const data = perfilHistorico[req.params.autopista];
  if (!data) return res.status(404).json({
    error: 'Autopista no encontrada', disponibles: Object.keys(perfilHistorico)
  });
  res.json(data);
});

app.get('/api/traffic/live', (req, res) => res.json(Object.values(trafficCache)));

app.get('/api/traffic/live/:id', (req, res) => {
  const d = trafficCache[req.params.id];
  d ? res.json(d) : res.status(404).json({ error: 'Punto no encontrado' });
});

app.get('/api/incidentes', (req, res) => {
  res.set('X-Data-Source', dataStatus.gcba ? 'gcba-live' : 'fallback');
  res.json(incidentesCache);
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
  const tick = simulateSensorTick();
  if (tick.updates.length > 0) {
    broadcast({ type: 'sensor_update', data: tick });
  }
}, 3000);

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
function simulateSensorTick() {
  const RADIO_KM = 0.25;
  const n = 4 + Math.floor(Math.random() * 5);
  const indices = new Set();
  while (indices.size < n) indices.add(Math.floor(Math.random() * sensorsData.length));

  const updates = [];
  const propagaciones = [];

  for (const idx of indices) {
    const s = sensorsData[idx];
    if (s.estado === 'offline') continue;

    const delta = (Math.random() - 0.5) * 16;
    s.cargaActual = Math.min(100, Math.max(5, Math.round(s.cargaActual + delta)));

    const esAutopista = s.interseccion.toLowerCase().includes('autopista');
    const velMax = esAutopista ? 80 : 40;
    s.velocidadKmh = Math.max(5, Math.round(velMax * (1 - s.cargaActual / 100) + Math.random() * 8));
    s.vehiculosPorMin = Math.round(s.cargaActual * 1.2 + Math.random() * 10);

    const r = Math.random();
    if (s.estado === 'activo' && r < 0.005) s.estado = 'degradado';
    else if (s.estado === 'degradado' && r < 0.04) s.estado = 'activo';
    else if (s.estado === 'degradado' && r < 0.008) s.estado = 'offline';
    else if (s.estado === 'offline' && r < 0.06) { s.estado = 'activo'; s.cargaActual = 30; }

    updates.push({
      id: s.id, estado: s.estado,
      cargaActual: s.cargaActual,
      velocidadKmh: s.velocidadKmh,
      vehiculosPorMin: s.vehiculosPorMin
    });

    if (s.cargaActual > 80 && s.estado === 'activo') {
      const afectados = sensorsData
        .filter(v => v.id !== s.id && haversineKm(s.lat, s.lng, v.lat, v.lng) < RADIO_KM)
        .map(v => v.id);
      if (afectados.length > 0) {
        afectados.forEach(vid => {
          const vecino = sensorsData.find(x => x.id === vid);
          if (vecino && vecino.estado === 'activo') {
            vecino.cargaActual = Math.min(100, vecino.cargaActual + Math.round(5 + Math.random() * 10));
          }
        });
        propagaciones.push({ origen: s.id, afectados });
      }
    }
  }

  return { updates, propagaciones };
}

function generateIoTTick(cfg) {
  const c = cfg.iot;

  const activeSensors = sensorsData.filter(s => s.estado !== 'offline');
  const sensor = activeSensors[Math.floor(Math.random() * activeSensors.length)];

  const r = Math.random();
  const status = r < c.errorRate ? 'ERR' : r < c.errorRate + c.warnRate ? 'WARN' : 'OK';

  const count = Math.max(1, Math.round(sensor.vehiculosPorMin + (Math.random() - 0.5) * 12));
  const speed = Math.max(5, Math.round(sensor.velocidadKmh + (Math.random() - 0.5) * 8));
  const lat   = Math.round(c.latencyMsMin + Math.random() * (c.latencyMsMax - c.latencyMsMin));
  const vpm   = Math.round(c.vehiclesPerMinBase + (Math.random() - 0.5) * c.vehiclesPerMinVariance);

  const zonaMap = {};
  sensorsData.forEach(s => {
    if (!zonaMap[s.zona]) zonaMap[s.zona] = { total: 0, count: 0 };
    zonaMap[s.zona].total += s.cargaActual;
    zonaMap[s.zona].count += 1;
  });
  const zones = Object.entries(zonaMap).map(([name, v]) => ({
    name,
    load: Math.min(100, Math.max(0,
      Math.round(v.total / v.count + (Math.random() * 10 - 5))
    ))
  }));

  return {
    timestamp: new Date().toISOString(),
    street: sensor.interseccion,
    sensor: sensor.tipo,
    sensorId: sensor.id,
    zona: sensor.zona,
    count, speed, status, lat, vpm,
    activeSensors: sensorsData.filter(s => s.estado === 'activo').length,
    alerts: sensorsData.filter(s => s.cargaActual > 80 && s.estado === 'activo').length,
    zones
  };
}

function generateAITick(cfg) {
  const c = cfg.ai;

  const activeSensors = sensorsData.filter(s => s.estado === 'activo');
  const s1 = activeSensors[Math.floor(Math.random() * activeSensors.length)];
  const s2 = activeSensors[Math.floor(Math.random() * activeSensors.length)];

  const actions = [
    `Intersección ${s1.interseccion}: verde extendido +${rand(c.greenExtensionSeconds)}s → congestión ↓ ${Math.round(5 + Math.random() * 15)}%`,
    `Corredor ${s1.zona}: ciclo adaptativo activado — Q-value: ${(0.6 + Math.random() * 0.35).toFixed(3)}`,
    `Sensor ${s1.id} (${s1.interseccion}): SATURADO (${s1.cargaActual}%) → desviar flujo`,
    `Reward episodio: +${(0.5 + Math.random() * 0.5).toFixed(2)} | ε=${c.epsilon.toFixed(3)} | γ=${c.gamma}`,
    `Predicción 15min: ${Math.round(40 + Math.random() * 50)}% prob. congestión en ${s2.zona}`,
    `Green wave activada: ${s1.zona} — ${Math.round(3 + Math.random() * 5)} semáforos sincronizados`,
    `Batch update: lr=${c.learningRate} | batch_size=${c.batchSize} | loss: ${(0.01 + Math.random() * 0.04).toFixed(4)}`,
    `Sensor ${s2.id} (${s2.interseccion}): velocidad ${s2.velocidadKmh}km/h — ajuste ciclo -${Math.round(5 + Math.random() * 10)}s`,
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

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const RADIO_PROPAGACION_KM = 0.25;
function getVecinos(sensorId) {
  const s = sensorState.find(x => x.id === sensorId);
  if (!s) return [];
  return sensorState
    .filter(x => x.id !== sensorId && haversineKm(s.lat, s.lng, x.lat, x.lng) < RADIO_PROPAGACION_KM)
    .map(x => x.id);
}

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

// --- CAPA 1: CSV histórico AUSA ---
async function cargarCSVHistorico() {
  const URL = 'https://data.buenosaires.gob.ar/dataset/flujo-vehicular-por-radares-ausa/resource/99fd16d7-513a-4ec3-b9ba-35f4cfdd931c/download';
  try {
    console.log('⏳ Descargando CSV AUSA 2025...');
    const resp = await axios.get(URL, { responseType: 'stream', timeout: 30000 });
    const acum = {};
    await new Promise((resolve, reject) => {
      resp.data.pipe(parse({ columns: true, skip_empty_lines: true, trim: true, relax_column_count: true, bom: true }))
        .on('data', row => {
          const autopista = (row.autopista || row.AUTOPISTA || '').trim();
          const hora = parseInt(row.hora || row.HORA || '0', 10);
          const cant = parseInt(row.cantidad_vehiculos || row.CANTIDAD_VEHICULOS || '0', 10);
          if (!autopista || isNaN(hora) || isNaN(cant)) return;
          if (!acum[autopista]) acum[autopista] = {};
          if (!acum[autopista][hora]) acum[autopista][hora] = [];
          acum[autopista][hora].push(cant);
        })
        .on('end', resolve)
        .on('error', reject);
    });
    perfilHistorico = {};
    Object.entries(acum).forEach(([auto, horas]) => {
      perfilHistorico[auto] = {};
      Object.entries(horas).forEach(([h, vals]) => {
        perfilHistorico[auto][h] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      });
    });
    dataStatus.ausa = true;
    console.log(`✓ CSV AUSA cargado: ${Object.keys(perfilHistorico).length} autopistas`);
    broadcast({ type: 'data_status', data: dataStatus });
  } catch (err) {
    console.warn('⚠ CSV AUSA no disponible, usando perfil base:', err.message);
    perfilHistorico['FALLBACK'] = {
      0:12, 1:8, 2:6, 3:5, 4:7, 5:14, 6:38, 7:72, 8:85, 9:80,
      10:65, 11:60, 12:58, 13:55, 14:62, 15:70, 16:85, 17:95,
      18:88, 19:72, 20:55, 21:40, 22:28, 23:18
    };
  }
}

// --- CAPA 2: TomTom tiempo real ---
async function fetchTrafficPoint(punto) {
  const url = `https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json` +
    `?point=${punto.lat},${punto.lng}&unit=KMPH&apiKey=${TOMTOM_KEY}`;
  const resp = await axios.get(url, { timeout: 8000 });
  const fd = resp.data.flowSegmentData;
  const congestionPct = Math.round((1 - fd.currentSpeed / fd.freeFlowSpeed) * 100);
  return {
    ...punto,
    currentSpeed: fd.currentSpeed, freeFlowSpeed: fd.freeFlowSpeed,
    jamFactor: fd.confidence ? Math.round((1 - fd.confidence) * 10) : null,
    congestionPct: Math.max(0, congestionPct),
    updatedAt: new Date().toISOString()
  };
}

async function pollTomTom() {
  if (!TOMTOM_KEY) {
    const hour = new Date().getHours();
    trafficPoints.forEach(p => {
      const base = perfilHistorico['FALLBACK']?.[hour] ?? 50;
      const congestionPct = Math.min(95, Math.max(5, Math.round(base + (Math.random() - 0.5) * 20)));
      trafficCache[p.id] = {
        ...p, currentSpeed: Math.round(40 * (1 - congestionPct / 100)),
        freeFlowSpeed: 60, congestionPct,
        jamFactor: Math.round(congestionPct / 10),
        updatedAt: new Date().toISOString(), fallback: true
      };
    });
    broadcast({ type: 'traffic_update', data: Object.values(trafficCache), fallback: true });
    return;
  }
  try {
    const results = await Promise.allSettled(trafficPoints.map(fetchTrafficPoint));
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') trafficCache[trafficPoints[i].id] = r.value;
      else console.warn(`⚠ TomTom ${trafficPoints[i].id}:`, r.reason?.message);
    });
    dataStatus.tomtom = true;
    broadcast({ type: 'traffic_update', data: Object.values(trafficCache) });
    broadcast({ type: 'data_status', data: dataStatus });
  } catch (err) {
    console.warn('⚠ TomTom polling error:', err.message);
  }
}

// --- CAPA 3: Incidentes GCBA ---
async function fetchIncidentes() {
  if (!GCBA_KEY) return;
  try {
    const resp = await axios.get(
      'https://apitransporte.buenosaires.gob.ar/transito/cortes',
      { params: { client_id: GCBA_KEY }, timeout: 10000 }
    );
    const nuevos = (resp.data || []).map(inc => ({
      tipo: inc.tipo || 'Corte',
      descripcion: inc.descripcion || inc.nombre || '',
      lat: parseFloat(inc.lat || inc.latitud || 0),
      lng: parseFloat(inc.lng || inc.longitud || 0),
      inicio: inc.fecha_inicio || inc.inicio || '',
      fin: inc.fecha_fin || inc.fin || ''
    })).filter(i => i.lat && i.lng);
    if (JSON.stringify(nuevos) !== JSON.stringify(incidentesCache)) {
      incidentesCache = nuevos;
      dataStatus.gcba = true;
      broadcast({ type: 'incidentes_update', data: incidentesCache });
      broadcast({ type: 'data_status', data: dataStatus });
    }
  } catch (err) {
    console.warn('⚠ API GCBA incidentes no disponible:', err.message);
  }
}

// --- Scheduling externo ---
cargarCSVHistorico();
pollTomTom();
const refreshMs = parseInt(process.env.DATA_REFRESH_INTERVAL_MS || '60000', 10);
setInterval(pollTomTom, refreshMs);
fetchIncidentes();
setInterval(fetchIncidentes, 5 * 60 * 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════╗`);
  console.log(`  ║  Syncro Dashboard                ║`);
  console.log(`  ║  http://localhost:${PORT}            ║`);
  console.log(`  ║  CABA Traffic Management System  ║`);
  console.log(`  ╚══════════════════════════════════╝\n`);
});
