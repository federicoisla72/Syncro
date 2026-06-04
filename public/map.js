// ============================================================
// SYNCRO — Módulo Mapa Leaflet
// Inicialización lazy: se llama desde showSection('map')
// ============================================================

let leafletMap = null;
let sensorMarkers = {};
let heatLayer = null;
let incidentMarkers = null;
let sensorLayerGroup = null;
let allSensors = [];
let layersActive = { heat: true, sensors: true };

function getSensorColor(sensor) {
  if (sensor.estado === 'offline')   return '#6b7280';
  if (sensor.estado === 'degradado') return '#f59e0b';
  if (sensor.cargaActual > 75)       return '#ef4444';
  if (sensor.cargaActual > 50)       return '#f59e0b';
  return '#22c55e';
}

function getSensorRadius(sensor) {
  if (sensor.estado === 'offline') return 5;
  return Math.round(7 + sensor.cargaActual * 0.08);
}

function buildPopup(s) {
  const color = getSensorColor(s);
  const esAutopista = s.interseccion.toLowerCase().includes('autopista');
  const velLibre = esAutopista ? 80 : 30;
  return `<div style="font-family:'JetBrains Mono',monospace;font-size:12px;min-width:200px;line-height:1.6">
    <b style="font-size:13px;font-family:'Space Grotesk',sans-serif">${s.interseccion}</b><br>
    <span style="color:#888">${s.zona}</span>
    <hr style="border-color:#333;margin:6px 0">
    <b>ID:</b> ${s.id} &nbsp;|&nbsp; <b>Tipo:</b> ${s.tipo}<br>
    <b>Estado:</b> <span style="color:${color}">${s.estado.toUpperCase()}</span><br>
    <b>Carga:</b> ${s.cargaActual}%<br>
    <b>Velocidad:</b> ${s.velocidadKmh} km/h
      <span style="color:#555">(libre: ${velLibre} km/h)</span><br>
    <b>Vehículos/min:</b> ${s.vehiculosPorMin}
  </div>`;
}

function initMap() {
  if (leafletMap) {
    setTimeout(() => leafletMap.invalidateSize(), 100);
    return;
  }

  leafletMap = L.map('map-container', { zoomControl: true })
    .setView([-34.6089, -58.3790], 15);
  incidentMarkers = L.layerGroup().addTo(leafletMap);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '© OpenStreetMap © CARTO',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(leafletMap);

  fetch('/api/sensors')
    .then(r => r.json())
    .then(data => {
      console.log(`✓ Sensores cargados: ${data.length}`);
      console.log(`  Bbox lat: ${Math.min(...data.map(s=>s.lat)).toFixed(4)} → ${Math.max(...data.map(s=>s.lat)).toFixed(4)}`);
      console.log(`  Bbox lng: ${Math.min(...data.map(s=>s.lng)).toFixed(4)} → ${Math.max(...data.map(s=>s.lng)).toFixed(4)}`);
      console.log(`  Centro calculado: ${((Math.min(...data.map(s=>s.lat))+Math.max(...data.map(s=>s.lat)))/2).toFixed(4)}, ${((Math.min(...data.map(s=>s.lng))+Math.max(...data.map(s=>s.lng)))/2).toFixed(4)}`);
      allSensors = data;
      renderAllSensors();
      renderHeatLayer();
      renderMapStats();
      renderTop5();
      const el = document.getElementById('map-last-update');
      if (el) el.textContent = new Date().toLocaleTimeString('es-AR');
      if (allSensors.length > 0) {
        const lats = allSensors.map(s => s.lat);
        const lngs = allSensors.map(s => s.lng);
        const bounds = L.latLngBounds(
          [Math.min(...lats) - 0.001, Math.min(...lngs) - 0.001],
          [Math.max(...lats) + 0.001, Math.max(...lngs) + 0.001]
        );
        leafletMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
      }
      setTimeout(() => leafletMap.invalidateSize(), 300);
    })
    .catch(err => console.error('Error cargando sensores:', err));
}

function renderAllSensors() {
  if (sensorLayerGroup) sensorLayerGroup.clearLayers();
  sensorLayerGroup = L.layerGroup();
  sensorMarkers = {};

  allSensors.forEach(s => {
    const col = getSensorColor(s);
    const marker = L.circleMarker([s.lat, s.lng], {
      radius: getSensorRadius(s),
      color: col,
      fillColor: col,
      fillOpacity: s.estado === 'offline' ? 0.3 : 0.75,
      weight: s.estado === 'offline' ? 0.5 : 1.5
    }).bindPopup(buildPopup(s), { maxWidth: 260 });

    sensorMarkers[s.id] = marker;
    sensorLayerGroup.addLayer(marker);
  });

  if (layersActive.sensors) sensorLayerGroup.addTo(leafletMap);
}

function renderHeatLayer() {
  if (heatLayer) leafletMap.removeLayer(heatLayer);
  const points = allSensors
    .filter(s => s.estado !== 'offline')
    .map(s => [s.lat, s.lng, s.cargaActual / 100]);

  heatLayer = L.heatLayer(points, {
    radius: 28, blur: 18, maxZoom: 17, max: 1.0,
    gradient: { 0.2: '#22c55e', 0.5: '#f59e0b', 0.8: '#ef4444' }
  });
  if (layersActive.heat) heatLayer.addTo(leafletMap);
}

function handleSensorUpdate(updates, propagaciones) {
  if (!leafletMap || !allSensors.length) return;

  updates.forEach(upd => {
    const sensor = allSensors.find(s => s.id === upd.id);
    if (!sensor) return;
    sensor.estado         = upd.estado;
    sensor.cargaActual    = upd.cargaActual;
    sensor.velocidadKmh   = upd.velocidadKmh;
    sensor.vehiculosPorMin = upd.vehiculosPorMin;

    const marker = sensorMarkers[upd.id];
    if (!marker) return;
    const col = getSensorColor(sensor);
    marker.setStyle({
      color: col, fillColor: col,
      radius: getSensorRadius(sensor),
      fillOpacity: sensor.estado === 'offline' ? 0.3 : 0.75,
      weight: sensor.estado === 'offline' ? 0.5 : 1.5
    });
    marker.setPopupContent(buildPopup(sensor));

    const el = marker.getElement();
    if (el) {
      if (sensor.cargaActual > 75 && sensor.estado === 'activo') {
        el.classList.add('sensor-pulse');
      } else {
        el.classList.remove('sensor-pulse');
      }
    }
  });

  if (propagaciones && propagaciones.length > 0) {
    propagaciones.forEach(p => {
      const origen = allSensors.find(s => s.id === p.origen);
      if (!origen) return;
      p.afectados.forEach(vid => {
        const vecino = allSensors.find(s => s.id === vid);
        if (!vecino) return;
        const line = L.polyline(
          [[origen.lat, origen.lng], [vecino.lat, vecino.lng]],
          { color: '#f59e0b', weight: 2, dashArray: '5 4', className: 'propagation-line' }
        ).addTo(leafletMap);
        setTimeout(() => { try { leafletMap.removeLayer(line); } catch (_) {} }, 2000);
      });
    });
  }

  if (heatLayer) {
    const points = allSensors
      .filter(s => s.estado !== 'offline')
      .map(s => [s.lat, s.lng, s.cargaActual / 100]);
    heatLayer.setLatLngs(points);
  }

  renderMapStats();
  renderTop5();
  const el = document.getElementById('map-last-update');
  if (el) el.textContent = new Date().toLocaleTimeString('es-AR');
}

function renderMapStats() {
  const activos    = allSensors.filter(s => s.estado === 'activo').length;
  const degradados = allSensors.filter(s => s.estado === 'degradado').length;
  const offline    = allSensors.filter(s => s.estado === 'offline').length;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('map-count-active',   activos);
  set('map-count-degraded', degradados);
  set('map-count-offline',  offline);
}

function renderTop5() {
  const top5 = [...allSensors]
    .filter(s => s.estado !== 'offline')
    .sort((a, b) => b.cargaActual - a.cargaActual)
    .slice(0, 5);

  const cont = document.getElementById('map-top5');
  if (!cont) return;
  cont.innerHTML = top5.map((s, i) => {
    const col = getSensorColor(s);
    const nombre = s.interseccion.length > 22
      ? s.interseccion.slice(0, 22) + '…'
      : s.interseccion;
    return `<div class="map-top5-item">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px">
        <span style="font-size:10px;color:var(--text-dim)">${i + 1}. ${s.id}</span>
        <span style="font-size:11px;font-weight:600;font-family:var(--font-mono);color:${col}">
          ${s.cargaActual}%
        </span>
      </div>
      <div class="map-top5-name">${nombre}</div>
      <div class="map-top5-zone">${s.zona}</div>
      <div class="map-top5-bar">
        <div class="map-top5-fill" style="width:${s.cargaActual}%;background:${col}"></div>
      </div>
    </div>`;
  }).join('');
}

function toggleMapLayer(layer) {
  if (!leafletMap) return;
  layersActive[layer] = !layersActive[layer];
  const btnId = layer === 'heat' ? 'btn-heat' : 'btn-sensors';
  const btn = document.getElementById(btnId);

  if (layer === 'heat') {
    if (layersActive.heat) heatLayer && heatLayer.addTo(leafletMap);
    else heatLayer && leafletMap.removeLayer(heatLayer);
  } else {
    if (layersActive.sensors) sensorLayerGroup && sensorLayerGroup.addTo(leafletMap);
    else sensorLayerGroup && leafletMap.removeLayer(sensorLayerGroup);
  }

  if (btn) {
    btn.style.borderColor = layersActive[layer] ? 'var(--blue)' : 'var(--border2)';
    btn.style.color       = layersActive[layer] ? 'var(--blue)' : 'var(--text-muted)';
  }
}

function handleIncidentes(incidentes) {
  if (!leafletMap || !incidentMarkers) return;
  incidentMarkers.clearLayers();
  incidentes.forEach(inc => {
    if (!inc.lat || !inc.lng) return;
    L.circleMarker([inc.lat, inc.lng], {
      radius: 10, color: '#ef4444', fillColor: '#ef4444',
      fillOpacity: 0.6, weight: 2, dashArray: '4 2'
    }).bindPopup(
      `<b style="color:#ef4444">⚠ ${inc.tipo}</b><br>${inc.descripcion}`
    ).addTo(incidentMarkers);
  });
  const badge = document.getElementById('event-badge');
  if (badge) {
    badge.style.display = incidentes.length > 0 ? 'flex' : 'none';
    badge.textContent   = incidentes.length;
  }
}

