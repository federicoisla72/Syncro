// =====================================================================
// SYNCRO — Frontend App
// =====================================================================

let cfg = {};
let ws;
let biChart = null;
let rrRunning = false;
let rrNodes = [], rrEdges = [], rrCongested = null, rrPath = [], rrAlt = [];
let errCount = 0;
let uptimeStart = Date.now();
let prevZoneLoads = {};
let currentEventId = 'normal';
let heatmapInterval = null;

// =====================================================================
// INIT
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  startClock();
  connectWS();
  document.getElementById('reroute-algo').addEventListener('change', e => {
    document.getElementById('rr-algo').textContent = e.target.value === 'astar' ? 'A*' : 'Dijkstra';
  });
});

// =====================================================================
// WEBSOCKET
// =====================================================================
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onopen = () => {
    setWsStatus('connected');
    ws.send(JSON.stringify({ type: 'subscribe', modules: ['iot','ai','bi'] }));
  };

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    switch (msg.type) {
      case 'config':
        cfg = msg.config;
        onConfigLoaded();
        break;
      case 'iot_tick':
        handleIoT(msg.data);
        break;
      case 'ai_tick':
        handleAI(msg.data);
        break;
      case 'bi_tick':
        handleBI(msg.data);
        break;
      case 'sensor_update':
        if (typeof handleSensorUpdate === 'function') {
          handleSensorUpdate(msg.data.updates, msg.data.propagaciones);
        }
        break;
      case 'traffic_update':
        handleTrafficUpdate(msg.data, msg.fallback);
        break;
      case 'data_status':
        updateDataStatusBanner(msg.data);
        break;
      case 'incidentes_update':
        if (typeof handleIncidentes === 'function') handleIncidentes(msg.data);
        break;
      case 'config_updated':
        cfg = msg.config;
        showToast('Configuración guardada y aplicada');
        break;
    }
  };

  ws.onclose = () => {
    setWsStatus('disconnected');
    setTimeout(connectWS, 3000);
  };
  ws.onerror = () => setWsStatus('error');
}

function setWsStatus(s) {
  const dot = document.getElementById('ws-dot');
  const lbl = document.getElementById('ws-label');
  dot.className = 'ws-dot';
  if (s === 'connected')    { dot.classList.add('connected'); lbl.textContent = 'En vivo'; }
  else if (s === 'error')   { dot.classList.add('error');     lbl.textContent = 'Error'; }
  else                       {                                  lbl.textContent = 'Reconectando...'; }
}

// =====================================================================
// NAVIGATION
// =====================================================================
function showSection(id, btn) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  document.getElementById('sec-' + id).classList.add('active');
  if (btn) btn.classList.add('active');
  if (id === 'reroute' && rrNodes.length === 0) buildGrid();
  if (id === 'map' && !leafletMap) initMap();
}

// =====================================================================
// ON CONFIG LOADED
// =====================================================================
function onConfigLoaded() {
  renderEventButtons();
  renderBIAnalysis();
  renderAIPipeline();
  renderAIDataset();
  renderConfigEditor();
  renderUseCases();
  buildGrid();
  triggerEvent('normal');
}

// =====================================================================
// IOT MODULE
// =====================================================================
function handleIoT(d) {
  setText('m-sensors', d.activeSensors);
  setText('m-vph', d.vpm.toLocaleString('es-AR'));
  setText('m-lat', d.lat + 'ms');
  setText('m-alerts', d.alerts);
  if (d.status === 'ERR') { errCount++; setText('m-errs', errCount); }
  updateCongestionBadge(d.zones);
  const pct = Math.max(99, 100 - errCount * 0.1).toFixed(1);
  setText('m-uptime', pct + '%');

  const log = document.getElementById('iot-log');
  const tag = d.status === 'ERR' ? 'err' : d.status === 'WARN' ? 'warn' : 'ok';
  const sensorLabel = d.sensorId ? `${d.sensorId} · ${d.sensor}` : d.sensor;
  addLogLine(log, `[${sensorLabel}] ${d.street} — ${d.count} veh/min @ ${d.speed}km/h`, tag);

  renderZones(d.zones);

  // sensor_update WS events (no iot_tick) manejan el mapa desde map.js
}

function renderZones(zones) {
  const cont = document.getElementById('zone-rows');
  cont.innerHTML = zones.map(z => {
    const prev = prevZoneLoads[z.name];
    let arrow = '';
    if (prev !== undefined) {
      arrow = z.load > prev + 1 ? '<span class="trend-up">↑</span>' :
              z.load < prev - 1 ? '<span class="trend-down">↓</span>' :
                                  '<span class="trend-flat">→</span>';
    }
    prevZoneLoads[z.name] = z.load;
    const col = z.load > 70 ? 'var(--red)' : z.load > 50 ? 'var(--amber)' : 'var(--green)';
    return `<div class="zone-row">
      <span class="zone-name">${z.name}</span>
      <span class="zone-trend">${arrow}</span>
      <div class="zone-bar"><div class="zone-fill" style="width:${z.load}%;background:${col}"></div></div>
      <span class="zone-pct" style="color:${col}">${z.load}%</span>
    </div>`;
  }).join('');
}

// =====================================================================
// AI MODULE
// =====================================================================
function handleAI(d) {
  setText('m-acc', d.accuracy + '%');
  setText('m-mse', d.mse);
  setText('m-ep', d.episodes.toLocaleString('es-AR'));
  setText('m-rw', '+' + d.reward);
  setText('m-lr', d.learningRate);
  setText('m-eps', d.epsilon);

  const log = document.getElementById('ai-log');
  addLogLine(log, d.action, 'ai');
}

function renderAIPipeline() {
  const steps = ['Recolección','Limpieza','Normalización','Entrenamiento','Validación','Deploy'];
  const activeStep = 3;
  const cont = document.getElementById('ai-pipeline');
  cont.innerHTML = steps.map((s, i) => {
    const cls = i < activeStep ? 'done' : i === activeStep ? 'active' : '';
    const icon = i < activeStep ? '✓' : i + 1;
    const arrow = i < steps.length - 1 ? '<div class="pipe-arrow"></div>' : '';
    return `<div class="pipe-step"><div class="pipe-dot ${cls}">${icon}</div><div class="pipe-label">${s}</div></div>${arrow}`;
  }).join('');
}

function renderAIDataset() {
  if (!cfg.ai) return;
  const c = cfg.ai;
  const rows = [
    ['Fuente', c.datasetSource],
    ['Registros', Number(c.datasetRecords).toLocaleString('es-AR')],
    ['Modelo', c.modelType],
    ['Variables', c.inputFeatures.join(', ')],
    ['Normalización', c.normalization],
    ['Split', `${Math.round(c.trainSplit*100)}% / ${Math.round(c.valSplit*100)}% / ${Math.round(c.testSplit*100)}%`],
    ['Batch size', c.batchSize],
    ['Learning rate', c.learningRate],
  ];
  document.getElementById('ai-dataset-info').innerHTML = rows.map(([k,v]) =>
    `<div class="dataset-row"><span class="ds-key">${k}</span><span class="ds-val">${v}</span></div>`
  ).join('');
}

// =====================================================================
// BI MODULE
// =====================================================================
function handleBI(d) {
  const m = Math.floor(d.avgWaitSeconds / 60);
  const s = d.avgWaitSeconds % 60;
  setText('bi-wait', `${m}m ${s}s`);
  setText('bi-cong', `-${d.congestionReduction}%`);
  setText('bi-acc',  `-${d.accidentReduction}%`);
  setText('bi-co2',  `${d.co2Tons}t`);
  updateBIChart(d.historicalHourly, d.todayHourly);
}

function renderBIAnalysis() {
  const rows = [
    { tipo: 'Descriptivo', cls: 'at-desc', icon: 'fa-chart-bar',
      text: 'Pico de congestión entre 8–9hs y 18–19hs. Microcentro y Once concentran el 38% del volumen total. Promedio de espera: 2m 14s en horas pico.' },
    { tipo: 'Predictivo', cls: 'at-pred', icon: 'fa-trending-up',
      text: 'Modelo LSTM predice +22% de congestión el viernes próximo por feriado puente. Probabilidad: 87%. Recomendación: activar protocolo pico horario desde las 16hs.' },
    { tipo: 'Causal', cls: 'at-caus', icon: 'fa-arrows-split-up-and-left',
      text: 'Análisis Granger: lluvia intensa causa aumento del 31% en tiempos de cola con lag de 12 minutos. Correlación lluvia–congestión: r=0.78 (p<0.01).' },
  ];
  document.getElementById('bi-analysis-rows').innerHTML = rows.map(r =>
    `<div class="analysis-row">
      <div class="analysis-type"><span class="analysis-tag ${r.cls}"><i class="fas ${r.icon}"></i> ${r.tipo}</span></div>
      <div class="analysis-text">${r.text}</div>
    </div>`
  ).join('');
}

function updateBIChart(hist, today) {
  const labels = Array.from({ length: 24 }, (_, i) => i + ':00');
  if (!biChart) {
    const ctx = document.getElementById('bi-chart').getContext('2d');
    biChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Hoy', data: today, borderColor: '#60a5fa', backgroundColor: 'transparent', borderWidth: 2, pointRadius: 0, tension: 0.4 },
          { label: 'Histórico', data: hist, borderColor: 'rgba(136,136,136,0.4)', backgroundColor: 'transparent', borderWidth: 1.5, pointRadius: 0, tension: 0.4, borderDash: [4, 4] },
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#555', font: { size: 10, family: 'JetBrains Mono' }, maxTicksLimit: 12 } },
          y: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#555', font: { size: 10, family: 'JetBrains Mono' } }, title: { display: true, text: 'Veh/min', color: '#555', font: { size: 10 } } }
        }
      }
    });
    // Intentar reemplazar histórico con datos reales AUSA
    fetch('/api/historico/global').then(r => r.json()).then(d => {
      const realHist = Array.from({ length: 24 }, (_, i) => d.hora[i] || 0);
      biChart.data.datasets[1].data = realHist;
      biChart.update('none');
    }).catch(() => {});
  } else {
    biChart.data.datasets[0].data = today;
    biChart.update('none');
  }
}

// =====================================================================
// EVENTS MODULE
// =====================================================================
function renderEventButtons() {
  if (!cfg.events) return;
  const cont = document.getElementById('event-btns');
  const icons = { normal:'fa-check-circle', boca:'fa-futbol', flood:'fa-droplet', marcha:'fa-people-group', pico:'fa-clock' };
  cont.innerHTML = Object.entries(cfg.events).map(([id, ev]) =>
    `<button class="event-btn" id="evbtn-${id}" onclick="triggerEvent('${id}')">
      <i class="fas ${icons[id] || 'fa-bolt'}"></i> ${ev.label}
    </button>`
  ).join('');
}

function triggerEvent(evId) {
  const ev = cfg.events[evId];
  if (!ev) return;
  currentEventId = evId;
  if (heatmapInterval) { clearInterval(heatmapInterval); heatmapInterval = null; }

  document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('active-event','active-normal'));
  const activeBtn = document.getElementById('evbtn-' + evId);
  if (activeBtn) activeBtn.classList.add(evId === 'normal' ? 'active-normal' : 'active-event');

  const ci = ev.congestionIndex;
  const ciEl = document.getElementById('ev-cong');
  ciEl.textContent = ci;
  ciEl.className = 'mc-val ' + (ci > 70 ? 'red' : ci > 50 ? 'amber' : 'green');
  setText('ev-crit', ev.criticalIntersections);
  setText('ev-proto', ev.protocol);
  setText('ev-radius', ev.affectedRadius || 'N/A');
  setText('ev-dur', ev.estimatedDurationMin ? ev.estimatedDurationMin + ' min' : '—');
  setText('ev-alt', ev.alternativeRoutes ? ev.alternativeRoutes.length : '0');

  drawEventMap(ev);
  renderEventLog(ev, evId);
  renderAltRoutes(ev.alternativeRoutes);

  document.getElementById('event-badge').style.display = evId !== 'normal' ? 'flex' : 'none';
  if (evId !== 'normal') {
    heatmapInterval = setInterval(() => drawEventMap(cfg.events[currentEventId]), 3000);
  }
}

const EVENT_LOGS = {
  normal: ['Sistema operando en modo estándar.', 'Todos los corredores con flujo fluido.', 'Semáforos en ciclo base: 30s / 30s.'],
  boca:   ['ALERTA: Evento masivo detectado — La Bombonera (cap. 57.000 personas).', 'Radio 2km: Brandsen, Irala, Pinzón — congestión CRÍTICA.', 'Protocolo ESTADIO activado: semáforos en modo evacuación.', 'App ciudadanos: notificación push enviada a 12.400 usuarios.', 'Corredores alternativos activados por IA.', 'Coordinación con Tránsito GCBA — canal B2G abierto.'],
  flood:  ['ALERTA HIDROLÓGICA: nivel Riachuelo +2.3m sobre umbral.', 'Zonas afectadas: La Boca, Barracas, Pompeya — acceso cerrado.', 'Protocolo INUNDACIÓN activado — 8 intersecciones bloqueadas.', 'Rerouteo masivo activado por IA.', 'Sincronización con Defensa Civil GCBA.', 'Tiempo estimado de normalización: 4hs.'],
  marcha: ['AVISO: Corte programado — Av. 9 de Julio desde Corrientes a Independencia.', 'Corrimiento de tráfico hacia Av. Callao y Av. Cerrito.', 'Semáforos en Córdoba y Corrientes: ciclo extendido 60s.', 'Tiempo de corte estimado: 3hs (14hs a 17hs).', 'Impacto: 23 líneas de colectivo desviadas — coordinación GCBA.', 'Sistema en modo EVENTO PÚBLICO — monitoreo reforzado.'],
  pico:   ['Hora pico detectada: 18:02hs — viernes.', 'Volumen vehicular: 148% sobre media diaria.', 'Corredores saturados: Corrientes, Santa Fe, Rivadavia.', 'IA: ciclos verdes extendidos en entradas de autopistas.', 'Green wave activada: Av. del Libertador sentido Retiro.', 'Predicción: normalización en 85 minutos.'],
};

function renderEventLog(ev, evId) {
  const log = document.getElementById('event-log');
  log.innerHTML = '';
  const lines = EVENT_LOGS[evId] || [];
  lines.forEach((msg, i) => {
    setTimeout(() => {
      const tag = i === 0 && evId !== 'normal' ? 'err' : 'ok';
      addLogLine(log, msg, tag);
    }, i * 350);
  });
}

function renderAltRoutes(routes) {
  const cont = document.getElementById('alt-routes');
  if (!routes || routes.length === 0) { cont.textContent = '—'; return; }
  cont.innerHTML = routes.map(r => `<span class="alt-route-tag"><i class="fas fa-route"></i> ${r}</span>`).join('');
}

function drawEventMap(ev) {
  const canvas = document.getElementById('event-canvas');
  const W = canvas.offsetWidth || 400;
  canvas.width = W; canvas.height = 280;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, 280);
  const rows = 7, cols = 9;
  const cw = W / cols, ch = 280 / rows;
  const mult = ev.loadMultiplier || 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let base = 0.15 + Math.random() * 0.3;
      if (currentEventId === 'boca'   && r > 4 && c > 5) base = 0.75 + Math.random() * 0.25;
      if (currentEventId === 'flood'  && r > 4)           base = 0.65 + Math.random() * 0.35;
      if (currentEventId === 'marcha' && c > 3 && c < 6)  base = 0.80 + Math.random() * 0.20;
      if (currentEventId === 'pico'   && (r === 3||r === 4)) base = 0.65 + Math.random() * 0.30;
      if (currentEventId === 'normal')                     base = 0.10 + Math.random() * 0.30;
      const load = Math.min(1, base * (mult / 1.5));
      const color = load > 0.65 ? `rgba(239,68,68,${load * 0.85})` :
                    load > 0.40 ? `rgba(245,158,11,${load * 0.85})` :
                                  `rgba(34,197,94,${load * 0.7})`;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4, 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = `10px 'JetBrains Mono'`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(load * 100) + '%', c * cw + cw / 2, r * ch + ch / 2);
    }
  }
}

// =====================================================================
// REROUTING MODULE
// =====================================================================
function buildGrid() {
  if (!cfg.rerouting) return;
  const canvas = document.getElementById('reroute-canvas');
  const W = Math.max(canvas.offsetWidth || 400, 300);
  const R = cfg.rerouting.gridRows, C = cfg.rerouting.gridCols;
  canvas.width = W; canvas.height = 320;
  const pw = W / (C + 1), ph = 320 / (R + 1);
  rrNodes = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    rrNodes.push({ id: r * C + c, r, c, x: Math.round(pw * (c + 1)), y: Math.round(ph * (r + 1)), load: 0.1 + Math.random() * 0.4 });
  }
  rrEdges = [];
  rrNodes.forEach(n => {
    if (n.c < C - 1) rrEdges.push({ a: n.id, b: n.id + 1, w: 1 + Math.random() });
    if (n.r < R - 1) rrEdges.push({ a: n.id, b: n.id + C, w: 1 + Math.random() });
  });
  rrPath = []; rrCongested = null; rrAlt = []; rrRunning = false;
  const startBtn = document.getElementById('reroute-start-btn');
  if (startBtn) startBtn.disabled = false;
  drawReroute();
}

function drawReroute() {
  const canvas = document.getElementById('reroute-canvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  rrEdges.forEach(e => {
    const a = rrNodes[e.a], b = rrNodes[e.b];
    const onPath = rrPath.length > 1 && rrPath.includes(e.a) && rrPath.includes(e.b) && Math.abs(rrPath.indexOf(e.a) - rrPath.indexOf(e.b)) === 1;
    const onAlt = rrAlt.length > 1 && rrAlt.includes(e.a) && rrAlt.includes(e.b) && Math.abs(rrAlt.indexOf(e.a) - rrAlt.indexOf(e.b)) === 1;
    const isCong = rrCongested !== null && (e.a === rrCongested || e.b === rrCongested);
    ctx.strokeStyle = isCong ? '#ef4444' : onAlt ? '#22c55e' : onPath ? '#f59e0b' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = (onPath || onAlt || isCong) ? 2.5 : 1;
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  });

  rrNodes.forEach(n => {
    const isCong = n.id === rrCongested;
    const onAlt = rrAlt.includes(n.id);
    const isEnd = n.id === 0 || n.id === rrNodes.length - 1;
    ctx.fillStyle = isCong ? '#ef4444' : onAlt ? '#22c55e' : isEnd ? '#60a5fa' : '#16161a';
    ctx.strokeStyle = isCong ? '#ef4444' : onAlt ? '#22c55e' : isEnd ? '#60a5fa' : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = (isCong || onAlt || isEnd) ? 2 : 0.5;
    ctx.beginPath(); ctx.arc(n.x, n.y, isCong ? 10 : 7, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    if (isEnd) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px JetBrains Mono';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(n.id === 0 ? 'S' : 'D', n.x, n.y);
    }
  });
}

function dijkstra(blocked) {
  const dist = {}, prev = {}, adj = {};
  rrNodes.forEach(n => { dist[n.id] = Infinity; prev[n.id] = null; adj[n.id] = []; });
  rrEdges.forEach(e => {
    if (e.a !== blocked && e.b !== blocked) {
      adj[e.a].push({ to: e.b, w: e.w });
      adj[e.b].push({ to: e.a, w: e.w });
    }
  });
  const src = 0, dst = rrNodes.length - 1;
  dist[src] = 0;
  const pq = [...rrNodes.map(n => n.id)];
  let evaluated = 0;
  while (pq.length) {
    pq.sort((a, b) => dist[a] - dist[b]);
    const u = pq.shift();
    if (dist[u] === Infinity) break;
    evaluated++;
    adj[u].forEach(({ to, w }) => { const nd = dist[u] + w; if (nd < dist[to]) { dist[to] = nd; prev[to] = u; } });
  }
  const path = [];
  let cur = dst;
  while (cur !== null) { path.unshift(cur); cur = prev[cur]; }
  return { path: path[0] === src ? path : [], evaluated };
}

function astar(blocked) {
  const h = (id) => {
    const n = rrNodes[id], dst = rrNodes[rrNodes.length - 1];
    return Math.abs(n.r - dst.r) + Math.abs(n.c - dst.c);
  };
  const dist = {}, prev = {}, adj = {};
  rrNodes.forEach(n => { dist[n.id] = Infinity; prev[n.id] = null; adj[n.id] = []; });
  rrEdges.forEach(e => {
    if (e.a !== blocked && e.b !== blocked) {
      adj[e.a].push({ to: e.b, w: e.w });
      adj[e.b].push({ to: e.a, w: e.w });
    }
  });
  const src = 0, dst = rrNodes.length - 1;
  dist[src] = 0;
  const open = new Set([src]);
  let evaluated = 0;
  while (open.size) {
    let u = [...open].reduce((best, id) => dist[id] + h(id) < dist[best] + h(best) ? id : best);
    if (u === dst) break;
    open.delete(u); evaluated++;
    adj[u].forEach(({ to, w }) => { const nd = dist[u] + w; if (nd < dist[to]) { dist[to] = nd; prev[to] = u; open.add(to); } });
  }
  const path = [];
  let cur = dst;
  while (cur !== null) { path.unshift(cur); cur = prev[cur]; }
  return { path: path[0] === src ? path : [], evaluated };
}

function startReroute() {
  if (rrRunning) return;
  rrRunning = true;
  const startBtn = document.getElementById('reroute-start-btn');
  if (startBtn) startBtn.disabled = true;

  const algo = document.getElementById('reroute-algo').value;
  const mid = Math.floor(rrNodes.length / 2) + Math.floor(Math.random() * 4);
  rrCongested = mid;

  const { path: direct } = dijkstra(null);
  rrPath = direct;
  drawReroute();

  const log = document.getElementById('reroute-log');
  log.innerHTML = '';

  const fn = algo === 'astar' ? astar : dijkstra;

  const steps = [
    () => { addLogLine(log, `Nodo ${mid} — carga: 98% — CONGESTIÓN CRÍTICA detectada`, 'err'); drawReroute(); },
    () => { addLogLine(log, `Iniciando ${algo.toUpperCase()} — grafo: ${rrNodes.length} nodos, ${rrEdges.length} aristas`, 'info'); },
    () => {
      const { path: alt, evaluated } = fn(mid);
      rrAlt = alt;
      setText('rr-nodes', evaluated);
      setText('rr-route', alt.length + ' saltos');
      setText('rr-save', Math.round(3 + Math.random() * 8) + ' min');
      setText('rr-load', Math.round(55 + Math.random() * 30) + '%');
      setText('rr-status', 'Activo');
      document.getElementById('rr-status').className = 'mc-val green';
      addLogLine(log, `Ruta alternativa: ${alt.slice(0, 5).join(' → ')}${alt.length > 5 ? ' ...' : ''} (${evaluated} nodos eval.)`, 'ok');
      drawReroute();
    },
    () => { addLogLine(log, `Semáforos ruta alt.: ciclo verde extendido +${cfg.rerouting?.greenWaveExtensionSec || 15}s`, 'ok'); },
    () => { addLogLine(log, `App ciudadanos: push enviado — desvío activo`, 'ok'); },
    () => { addLogLine(log, `Nodo ${mid}: carga 98% → 41% — redistribución completada`, 'ok'); rrRunning = false; const sb = document.getElementById('reroute-start-btn'); if (sb) sb.disabled = false; },
  ];

  let i = 0;
  const stepMs = cfg.rerouting?.animationStepMs || 900;
  const run = () => { if (i < steps.length) { steps[i++](); setTimeout(run, stepMs); } };
  run();
}

function resetReroute() {
  rrRunning = false;
  rrPath = []; rrCongested = null; rrAlt = [];
  const startBtn = document.getElementById('reroute-start-btn');
  if (startBtn) startBtn.disabled = false;
  ['rr-nodes','rr-route','rr-save','rr-load'].forEach(id => setText(id, '—'));
  setText('rr-status', 'Listo');
  document.getElementById('rr-status').className = 'mc-val amber';
  document.getElementById('reroute-log').innerHTML = '';
  buildGrid();
}

// =====================================================================
// CONFIG EDITOR
// =====================================================================
function renderConfigEditor() {
  if (!cfg) return;
  const cont = document.getElementById('config-sections');
  const sections = [
    { key: 'system', label: 'Sistema', icon: 'fa-server',
      fields: [
        { path: 'system.updateIntervalMs', label: 'Intervalo de actualización (ms)', type: 'range', min: 500, max: 10000, step: 500 },
        { path: 'system.logMaxLines', label: 'Líneas máx. en log', type: 'number' },
      ]
    },
    { key: 'iot', label: 'IoT / Sensores', icon: 'fa-satellite-dish',
      fields: [
        { path: 'iot.totalSensors', label: 'Total sensores', type: 'number' },
        { path: 'iot.vehiclesPerMinBase', label: 'Base vehículos/min', type: 'number' },
        { path: 'iot.vehiclesPerMinVariance', label: 'Varianza vehículos/min', type: 'number' },
        { path: 'iot.latencyMsMin', label: 'Latencia mínima (ms)', type: 'number' },
        { path: 'iot.latencyMsMax', label: 'Latencia máxima (ms)', type: 'number' },
        { path: 'iot.errorRate', label: 'Tasa de error (0–1)', type: 'number' },
        { path: 'iot.warnRate', label: 'Tasa de advertencia (0–1)', type: 'number' },
      ]
    },
    { key: 'ai', label: 'Motor IA', icon: 'fa-brain',
      fields: [
        { path: 'ai.modelType', label: 'Tipo de modelo', type: 'text' },
        { path: 'ai.datasetRecords', label: 'Registros en dataset', type: 'number' },
        { path: 'ai.learningRate', label: 'Learning rate', type: 'number' },
        { path: 'ai.gamma', label: 'Gamma (γ)', type: 'number' },
        { path: 'ai.epsilon', label: 'Epsilon (ε)', type: 'number' },
        { path: 'ai.batchSize', label: 'Batch size', type: 'number' },
        { path: 'ai.congestionThreshold', label: 'Umbral congestión (%)', type: 'range', min: 50, max: 95, step: 5 },
        { path: 'ai.initialAccuracy', label: 'Accuracy inicial (%)', type: 'range', min: 70, max: 99, step: 1 },
        { path: 'ai.trainSplit', label: 'Split entrenamiento (0–1)', type: 'number' },
      ]
    },
    { key: 'rerouting', label: 'Rerouteo', icon: 'fa-route',
      fields: [
        { path: 'rerouting.gridRows', label: 'Filas de la grilla', type: 'range', min: 3, max: 10, step: 1 },
        { path: 'rerouting.gridCols', label: 'Columnas de la grilla', type: 'range', min: 4, max: 14, step: 1 },
        { path: 'rerouting.animationStepMs', label: 'Velocidad animación (ms)', type: 'range', min: 300, max: 2000, step: 100 },
        { path: 'rerouting.greenWaveExtensionSec', label: 'Extensión ola verde (s)', type: 'number' },
      ]
    },
    { key: 'events.boca', label: 'Evento: Partido Boca', icon: 'fa-futbol',
      fields: [
        { path: 'events.boca.congestionIndex', label: 'Índice congestión', type: 'range', min: 50, max: 100, step: 1 },
        { path: 'events.boca.criticalIntersections', label: 'Intersecciones críticas', type: 'number' },
        { path: 'events.boca.loadMultiplier', label: 'Multiplicador de carga', type: 'number' },
        { path: 'events.boca.estimatedDurationMin', label: 'Duración estimada (min)', type: 'number' },
      ]
    },
    { key: 'events.flood', label: 'Evento: Inundación', icon: 'fa-droplet',
      fields: [
        { path: 'events.flood.congestionIndex', label: 'Índice congestión', type: 'range', min: 50, max: 100, step: 1 },
        { path: 'events.flood.criticalIntersections', label: 'Intersecciones críticas', type: 'number' },
        { path: 'events.flood.loadMultiplier', label: 'Multiplicador de carga', type: 'number' },
        { path: 'events.flood.estimatedDurationMin', label: 'Duración estimada (min)', type: 'number' },
      ]
    },
  ];

  cont.innerHTML = sections.map(sec => `
    <div class="config-group">
      <div class="config-group-title"><i class="fas ${sec.icon}"></i> ${sec.label}</div>
      <div class="config-fields">
        ${sec.fields.map(f => renderConfigField(f)).join('')}
      </div>
    </div>
  `).join('');
}

function renderConfigField(f) {
  const val = getPath(cfg, f.path);
  const id = 'cfg-' + f.path.replace(/\./g, '-');
  if (f.type === 'range') {
    return `<div class="config-field">
      <div class="cf-label">${f.label} <span class="cf-range-val" id="${id}-val">${val}</span></div>
      <input class="cf-input" type="range" id="${id}" min="${f.min}" max="${f.max}" step="${f.step||1}" value="${val}"
        oninput="document.getElementById('${id}-val').textContent=this.value">
    </div>`;
  }
  return `<div class="config-field">
    <div class="cf-label">${f.label}</div>
    <input class="cf-input" type="${f.type}" id="${id}" value="${val}">
  </div>`;
}

function saveConfig() {
  const patches = {};
  document.querySelectorAll('.cf-input').forEach(input => {
    const path = input.id.replace('cfg-', '').replace(/-/g, '.');
    const raw = input.value;
    const parsed = isNaN(raw) ? raw : Number(raw);
    setPath(patches, path, parsed);
  });
  fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patches)
  }).then(r => r.json()).then(d => {
    cfg = d.config;
    renderAIDataset();
    buildGrid();
    showToast('Configuración guardada y aplicada al servidor');
  });
}

function loadConfig() {
  fetch('/api/config').then(r => r.json()).then(d => { cfg = d; renderConfigEditor(); });
}

// =====================================================================
// UTILS
// =====================================================================
function addLogLine(el, msg, tag = 'info') {
  const t = new Date().toLocaleTimeString('es-AR');
  const tagClass = { ok:'log-ok', warn:'log-warn', err:'log-err', info:'log-info', ai:'log-ai' }[tag] || 'log-info';
  const tagLabel = { ok:'OK', warn:'WARN', err:'ALERTA', info:'INFO', ai:'IA' }[tag] || tag.toUpperCase();
  const line = document.createElement('div');
  line.className = 'log-line';
  line.innerHTML = `<span class="log-ts">${t}</span> <span class="log-tag ${tagClass}">${tagLabel}</span> ${msg}`;
  el.insertBefore(line, el.firstChild);
  const max = cfg.system?.logMaxLines || 50;
  while (el.children.length > max) el.removeChild(el.lastChild);
}

function clearLog(id) { document.getElementById(id).innerHTML = ''; }

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => o?.[k], obj) ?? '';
}

function setPath(obj, path, val) {
  const parts = path.split('.');
  let cur = obj;
  parts.forEach((k, i) => {
    if (i === parts.length - 1) cur[k] = val;
    else { cur[k] = cur[k] || {}; cur = cur[k]; }
  });
}

function startClock() {
  const update = () => {
    document.getElementById('clock').textContent =
      new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  update();
  setInterval(update, 1000);
}

// =====================================================================
// CONGESTION BADGE (Feature E)
// =====================================================================
function updateCongestionBadge(zones) {
  const avg = zones.reduce((s, z) => s + z.load, 0) / zones.length;
  const cls = avg > 70 ? 'crit' : avg > 50 ? 'mod' : 'fluid';
  const label = avg > 70 ? 'CRÍTICO' : avg > 50 ? 'MODERADO' : 'FLUIDO';
  const dot = document.getElementById('cong-dot');
  const lvl = document.getElementById('cong-level');
  if (!dot || !lvl) return;
  dot.className = 'cong-dot ' + cls;
  lvl.className = 'cong-level ' + cls;
  lvl.textContent = label;
}

// =====================================================================
// USE CASES
// =====================================================================
function navTo(sectionId) {
  const btn = document.querySelector(`[data-section="${sectionId}"]`);
  showSection(sectionId, btn);
}

const USE_CASES = [
  {
    id: 'cu1',
    title: 'Partido Boca — evacuación masiva',
    icon: 'fa-futbol', color: 'red',
    desc: 'Evento masivo detectado en La Bombonera (57.000 espectadores). El sistema activa protocolo de estadio, redibuja el heatmap de La Boca/Barracas y ejecuta rerouteo automático vía Dijkstra.',
    steps: [
      { delay: 0,    tag: 'info', log: 'Navegando a Eventos críticos...', action: () => navTo('events') },
      { delay: 700,  tag: 'err',  log: 'ALERTA: Evento masivo — Estadio La Bombonera. Radio 2km crítico.', action: () => triggerEvent('boca') },
      { delay: 2500, tag: 'info', log: 'Activando rerouteo automático — algoritmo: Dijkstra.', action: () => { navTo('reroute'); document.getElementById('reroute-algo').value = 'dijkstra'; document.getElementById('rr-algo').textContent = 'Dijkstra'; buildGrid(); } },
      { delay: 1200, tag: 'ok',   log: 'Simulando congestión en nodo crítico...', action: () => startReroute() },
    ]
  },
  {
    id: 'cu2',
    title: 'Inundación zona sur — emergencia hídrica',
    icon: 'fa-droplet', color: 'blue',
    desc: 'Nivel Riachuelo supera umbral (+2.3m). Sistema cierra intersecciones en La Boca y Barracas, activa coordinación con Defensa Civil y reroutea el flujo vehicular.',
    steps: [
      { delay: 0,    tag: 'info', log: 'Sensor hidrológico: nivel Riachuelo +2.3m sobre umbral crítico.', action: () => navTo('events') },
      { delay: 700,  tag: 'err',  log: 'ALERTA HIDROLÓGICA — protocolo INUNDACIÓN activado.', action: () => triggerEvent('flood') },
      { delay: 2500, tag: 'info', log: 'Consultando análisis BI — correlación lluvia/congestión.', action: () => navTo('bi') },
      { delay: 2000, tag: 'ok',   log: 'Causal: lluvia intensa → +31% tiempo de cola (lag 12min, r=0.78).', action: () => {} },
      { delay: 2000, tag: 'info', log: 'Iniciando rerouteo masivo por IA...', action: () => { navTo('reroute'); buildGrid(); } },
      { delay: 1000, tag: 'ok',   log: 'Congestión redistribuida. Corredores alternativos activos.', action: () => startReroute() },
    ]
  },
  {
    id: 'cu3',
    title: 'Hora pico predecida por IA',
    icon: 'fa-clock', color: 'amber',
    desc: 'El modelo LSTM anticipa la hora pico del viernes con 87% de probabilidad. Se activa protocolo preventivo y green wave antes de que la congestión sea crítica.',
    steps: [
      { delay: 0,    tag: 'info', log: 'LSTM: predicción +22% congestión — viernes 18hs (prob. 87%).', action: () => navTo('bi') },
      { delay: 1500, tag: 'ok',   log: 'Análisis predictivo: recomendación — protocolo PICO desde 16hs.', action: () => {} },
      { delay: 2000, tag: 'info', log: 'Activando protocolo PICO HORARIO preventivo.', action: () => { navTo('events'); triggerEvent('pico'); } },
      { delay: 2000, tag: 'ok',   log: 'Green wave: Av. del Libertador sentido Retiro activada.', action: () => { navTo('reroute'); document.getElementById('reroute-algo').value = 'astar'; document.getElementById('rr-algo').textContent = 'A*'; buildGrid(); } },
      { delay: 1200, tag: 'ok',   log: 'A* calculando ruta óptima con heurística Manhattan...', action: () => startReroute() },
    ]
  },
  {
    id: 'cu4',
    title: 'Dijkstra vs A* — benchmark comparativo',
    icon: 'fa-code-compare', color: 'green',
    desc: 'Ambos algoritmos corren sobre el mismo grafo de intersecciones con el mismo nodo bloqueado. Compara nodos evaluados y eficiencia para demostrar la ventaja de la heurística A*.',
    steps: [
      { delay: 0,    tag: 'info', log: 'Generando grafo de intersecciones...', action: () => { navTo('reroute'); buildGrid(); } },
      { delay: 1000, tag: 'info', log: 'Ejecutando Dijkstra y A* sobre el mismo grafo...', action: () => {} },
      { delay: 1500, tag: 'ok',   log: 'Comparación completada — ver resultados en sección Rerouteo.', action: () => runBenchmark() },
    ]
  },
];

function renderUseCases() {
  const grid = document.getElementById('usecases-grid');
  if (!grid) return;
  grid.innerHTML = USE_CASES.map(uc => `
    <div class="uc-card">
      <div class="uc-card-header">
        <div class="uc-icon ${uc.color}"><i class="fas ${uc.icon}"></i></div>
        <div>
          <div class="uc-card-title">${uc.title}</div>
          <div class="uc-card-id">${uc.id.toUpperCase().replace('CU', 'CU-')}</div>
        </div>
      </div>
      <div class="uc-desc">${uc.desc}</div>
      <button class="btn-primary uc-run-btn" onclick="runUseCase('${uc.id}')">
        <i class="fas fa-play"></i> Ejecutar demo
      </button>
    </div>
  `).join('');
}

function runUseCase(ucId) {
  const uc = USE_CASES.find(u => u.id === ucId);
  if (!uc) return;

  document.querySelectorAll('.uc-run-btn').forEach(b => b.disabled = true);

  const prog = document.getElementById('uc-progress');
  prog.style.display = 'block';
  document.getElementById('uc-progress-title').textContent = uc.title;
  const log = document.getElementById('uc-log');
  log.innerHTML = '';

  addLogLine(log, `Iniciando demo: ${uc.title}`, 'info');

  let accumulated = 0;
  uc.steps.forEach(step => {
    accumulated += step.delay;
    setTimeout(() => {
      step.action();
      if (step.log) addLogLine(log, step.log, step.tag || 'info');
    }, accumulated);
  });

  setTimeout(() => {
    document.querySelectorAll('.uc-run-btn').forEach(b => b.disabled = false);
    addLogLine(log, 'Demo completada ✓', 'ok');
  }, accumulated + 500);
}

function runBenchmark() {
  if (rrNodes.length === 0) buildGrid();
  const mid = Math.floor(rrNodes.length / 2) + 2;
  rrCongested = mid;

  const dDirect = dijkstra(null);
  rrPath = dDirect.path;

  const dBlocked = dijkstra(mid);
  const aBlocked = astar(mid);
  rrAlt = dBlocked.path;
  drawReroute();

  const log = document.getElementById('reroute-log');
  log.innerHTML = '';
  addLogLine(log, `Grafo: ${rrNodes.length} nodos · ${rrEdges.length} aristas`, 'info');
  addLogLine(log, `Nodo congestionado bloqueado: ${mid}`, 'err');
  addLogLine(log, `DIJKSTRA — evaluados: ${dBlocked.evaluated} nodos · ruta: ${dBlocked.path.length} saltos`, 'ok');
  addLogLine(log, `A*       — evaluados: ${aBlocked.evaluated} nodos · ruta: ${aBlocked.path.length} saltos`, 'ai');
  const saved = dBlocked.evaluated - aBlocked.evaluated;
  const pct = dBlocked.evaluated > 0 ? Math.round(Math.abs(saved) / dBlocked.evaluated * 100) : 0;
  const winner = saved > 0 ? `A* evaluó ${saved} nodos menos — ${pct}% más eficiente` : `Dijkstra evaluó ${-saved} nodos menos en este grafo`;
  addLogLine(log, winner, 'ok');

  setText('rr-algo', 'D vs A*');
  setText('rr-nodes', `D:${dBlocked.evaluated} / A*:${aBlocked.evaluated}`);
  setText('rr-route', `${dBlocked.path.length} saltos`);
  setText('rr-status', 'Benchmark');
  document.getElementById('rr-status').className = 'mc-val blue';
  setText('rr-save', `${pct}% dif.`);
  setText('rr-load', '—');
}

function showToast(msg) {
  const t = document.createElement('div');
  t.style.cssText = `position:fixed;bottom:20px;right:20px;background:#1a1a1f;border:1px solid rgba(34,197,94,.4);color:#22c55e;padding:10px 16px;border-radius:8px;font-size:12px;font-family:'JetBrains Mono',monospace;z-index:9999;animation:fadeIn .2s ease`;
  t.textContent = '✓ ' + msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// Lógica del mapa en public/map.js

// =====================================================================
// DATOS EXTERNOS — handlers WS
// =====================================================================
function handleTrafficUpdate(points, isFallback) {
  updateDataStatusBanner({ tomtom: !isFallback });
  if (typeof updateTomTomMarkers === 'function') updateTomTomMarkers(points);
  if (!points || !points.length) return;
  const avgJam = points.reduce((s, p) => s + (p.jamFactor || 0), 0) / points.length;
  const el = document.getElementById('bi-jam-avg');
  if (el) el.textContent = avgJam.toFixed(1) + '/10';
}

function updateDataStatusBanner(status) {
  let banner = document.getElementById('data-status-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'data-status-banner';
    banner.style.cssText = 'position:fixed;bottom:60px;right:20px;padding:6px 14px;' +
      'border-radius:8px;font-size:11px;font-family:var(--font-mono);z-index:9999;transition:all .3s';
    document.body.appendChild(banner);
  }
  if (status.ausa && status.tomtom && status.gcba) {
    banner.style.cssText += ';background:rgba(34,197,94,.15);border:1px solid rgba(34,197,94,.4);color:#22c55e';
    banner.textContent = '✓ Datos reales — TomTom + AUSA + GCBA';
  } else if (status.tomtom || status.ausa) {
    banner.style.cssText += ';background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.4);color:#f59e0b';
    banner.textContent = '◑ ' + (status.tomtom ? 'TomTom activo' : 'AUSA activo') +
      ' | ' + (status.gcba ? 'GCBA activo' : 'Incidentes: N/D');
  } else {
    banner.style.cssText += ';background:rgba(107,114,128,.15);border:1px solid rgba(107,114,128,.4);color:#9ca3af';
    banner.textContent = '○ Modo simulación — calibrado con AUSA 2025';
  }
}
