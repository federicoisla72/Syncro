# Syncro — Sistema de Gestión de Tráfico Inteligente
**Grupo 5 · UADE · Tendencias Tecnológicas · Mg. Moisés Evaristo Bueno**

> Prototipo funcional de smart city aplicado a CABA (Buenos Aires).
> Simula la gestión de tráfico en tiempo real combinando IoT, IA, BI y datos reales.

---

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Backend | Node.js + Express + WebSocket (`ws`) |
| Frontend | HTML / CSS / JS vanilla + Chart.js + Leaflet.js |
| Mapa | Leaflet 1.9.4 + Leaflet.heat + CartoDB Dark tiles |
| IA simulada | DQN + LSTM (simulado con perfil real AUSA) |
| Datos históricos | CSV BA Data Abierta — AUSA Radares 2025 |
| Datos en vivo | TomTom Traffic Flow API v5 (opcional) |
| Incidentes | API Transporte GCBA (opcional) |
| Configuración | `src/config/params.json` — editable en vivo desde la UI |

---

## Instalación rápida

```bash
cd syncro
npm install
npm start
# → http://localhost:3000
```

### Con datos reales (opcional)

```bash
cp .env.example .env
# Editar .env con las API keys obtenidas
npm install axios csv-parse dotenv node-cron
npm start
```

---

## Módulos del sistema

| Módulo | Estado | Descripción |
|---|---|---|
| 🗺 **Mapa en vivo** | ✅ | 55 sensores IoT reales sobre mapa Leaflet de CABA |
| 📡 **IoT / Sensores** | ✅ | Feed en tiempo real con intersecciones reales de Monserrat |
| 🧠 **Motor IA** | ✅ | Pipeline DQN+LSTM, decisiones del agente, métricas RL |
| 📊 **BI / Análisis** | ✅ | Volumen vehicular con datos AUSA reales, análisis descriptivo/predictivo/causal |
| ⚡ **Eventos críticos** | ✅ | Partido Boca, inundación, manifestación, hora pico — simulación en fases |
| 🔀 **Rerouteo dinámico** | ✅ | Dijkstra / A* animado sobre grilla configurable |
| ⚙️ **Configuración** | ✅ | Editor en vivo de todos los parámetros del sistema |

---

## Estructura del proyecto

```
syncro/
├── server.js                  ← Servidor Express + WebSocket + generadores de datos
├── package.json
├── .env.example               ← Variables de entorno (API keys)
├── src/
│   ├── config/
│   │   ├── params.json        ← Parámetros configurables (IoT, IA, BI, eventos, rerouteo)
│   │   └── traffic_points.json← 12 puntos TomTom para datos de velocidad real
│   └── data/
│       └── sensors.json       ← 55 sensores IoT con coordenadas GPS reales de CABA
└── public/
    ├── index.html             ← Shell HTML con todos los módulos
    ├── styles.css             ← Tema oscuro industrial
    ├── app.js                 ← Lógica principal: WebSocket, IoT, IA, BI, rerouteo, config
    └── map.js                 ← Módulo Leaflet: sensores, heatmap, propagación
```

---

## Sensores IoT — `src/data/sensors.json`

**55 sensores** con coordenadas GPS verificadas contra Wikipedia (estaciones de subte) y OpenStreetMap.

### Zona de cobertura

Área focal de ~2km² centrada en **Monserrat / Plaza de Mayo / Autopista 25 de Mayo**:

```
Norte:  -34.5990  (Av. Tucumán / 9 de Julio Norte)
Sur:    -34.6246  (Av. San Juan / San Telmo)
Oeste:  -58.3930  (Av. Callao / Congreso)
Este:   -58.3688  (Paseo Colón / Puerto Madero)
```

### Distribución por zona

| Zona | Sensores | Carga base |
|---|---|---|
| 9 de Julio (Norte/Centro/Sur) | 9 | 70–95% |
| Autopista 25 de Mayo | 7 | 76–92% |
| Monserrat | 7 | 63–88% |
| Av. de Mayo | 6 | 62–90% |
| Microcentro | 6 | 42–74% |
| San Telmo | 6 | 41–58% |
| Paseo Colón | 3 | 42–67% |
| Congreso | 3 | 62–72% |
| Otros (Plaza de Mayo, Obelisco, UADE...) | 8 | variado |

### Schema de cada sensor

```json
{
  "id": "S-010",
  "lat": -34.6089,
  "lng": -58.3814,
  "zona": "9 de Julio Centro",
  "interseccion": "Av. 9 de Julio & Av. de Mayo",
  "tipo": "Lazo magnético",
  "estado": "activo",
  "cargaActual": 95,
  "velocidadKmh": 8,
  "vehiculosPorMin": 97
}
```

**Tipos de sensor**: Lazo magnético · Cámara PTZ · Radar Doppler · Sensor IR · Loop piezo

**Estados posibles**: `activo` (51) · `degradado` (3) · `offline` (1)

---

## Arquitectura de datos — 3 capas

### Capa 1 — Datos históricos (sin API key)
- **Fuente**: BA Data Abierta — AUSA Radares
- **URL**: https://data.buenosaires.gob.ar/dataset/flujo-vehicular-por-radares-ausa
- **Uso**: Perfil horario real 2025 para gráfico BI y calibración de umbrales IA
- **Columnas CSV**: `fecha`, `hora`, `autopista`, `ubicacion_radar`, `cantidad_vehiculos`

### Capa 2 — Tráfico en tiempo real (requiere API key)
- **Fuente**: TomTom Traffic Flow API v5
- **Registro gratuito**: https://developer.tomtom.com (2.500 req/día)
- **Datos**: `currentSpeed`, `freeFlowSpeed`, `jamFactor` (0–10), `congestionPct`
- **Polling**: cada 60 segundos sobre 12 puntos estratégicos de CABA

### Capa 3 — Incidentes en tiempo real (requiere API key)
- **Fuente**: API Transporte GCBA
- **Registro**: https://buenosaires.gob.ar/desarrollourbano/transporte/apitransporte
- **Datos**: cortes activos con tipo, descripción, coordenadas y vigencia
- **Polling**: cada 5 minutos

### Modos de operación

| Modo | Banner | APIs activas |
|---|---|---|
| **Completo** | 🟢 "Datos reales — TomTom + AUSA + GCBA" | Todas |
| **Parcial** | 🟡 "TomTom activo \| Incidentes: N/D" | TomTom + AUSA |
| **Fallback** | ⚫ "Modo simulación — calibrado con AUSA 2025" | Ninguna |

El sistema funciona igual en los 3 modos. El usuario solo ve el banner de estado.

---

## Mapa en vivo — `public/map.js`

- **Tiles**: CartoDB Dark Matter (tema oscuro)
- **Centro**: `-34.6089, -58.3790` (Av. de Mayo — verificado Wikipedia)
- **Zoom inicial**: 15 (nivel de cuadras)
- **Bounds automáticos**: `fitBounds()` al cargar para mostrar todos los sensores

### Comportamiento de los sensores en el mapa

| Carga | Color del círculo |
|---|---|
| < 50% | 🟢 Verde |
| 50–75% | 🟡 Amarillo |
| > 75% | 🔴 Rojo |
| Degradado | 🟠 Naranja |
| Offline | ⚫ Gris |

El radio del círculo escala con la carga: `radius = 7 + cargaActual × 0.08`

### Propagación de congestión

Cuando un sensor supera el 80% de carga, contagia a sus vecinos dentro de un radio de **250 metros** (cálculo Haversine). Las líneas de propagación aparecen como trazos punteados amarillos con animación de 2 segundos.

Fórmula usada en `server.js`:
```js
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2-lat1)*Math.PI/180;
  const dLng = (lng2-lng1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 +
            Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
```

---

## Motor de IA

| Parámetro | Valor |
|---|---|
| Modelo | DQN (Deep Q-Network) + LSTM |
| Dataset | BA Data Open 2020–2025 (2.3M registros) |
| Variables de entrada | flujo, velocidad, hora, clima, eventos, dia_semana, tipo_via |
| Normalización | MinMaxScaler por hora y zona |
| Split | 70% train / 15% val / 15% test |
| Learning rate | 0.001 |
| Gamma (γ) | 0.95 |
| Epsilon (ε) | 0.1 |
| Batch size | 64 |
| Umbral congestión | 75% |

---

## Eventos críticos

Cuatro escenarios de stress simulados con lógica de propagación en 3 fases:

| Evento | Índice congestión | Intersecciones críticas | Duración est. |
|---|---|---|---|
| ⚽ Partido Boca (La Bombonera) | 87/100 | 11 | 180 min |
| 🌊 Inundación zona sur | 74/100 | 8 | 240 min |
| 📢 Manifestación 9 de Julio | 91/100 | 15 | 180 min |
| 🕔 Hora pico — viernes 18hs | 78/100 | 9 | 85 min |

---

## Rerouteo dinámico

Dos algoritmos implementados sobre grilla configurable:

- **Dijkstra**: búsqueda óptima, evalúa todos los nodos
- **A\*** (A-Star): heurística Manhattan, más rápido en grillas grandes

Configurar en `params.json`:
```jsonc
"rerouting": {
  "gridRows": 6,            // Filas de la grilla
  "gridCols": 8,            // Columnas
  "animationStepMs": 900,   // Velocidad de animación (ms)
  "greenWaveExtensionSec": 15  // Extensión ola verde en rutas alternativas
}
```

---

## WebSocket API

```
ws://localhost:3000

── Mensajes del servidor → cliente ──────────────────────────
{ type: "iot_tick",        data: { street, sensor, sensorId, zona, count, speed, zones... } }
{ type: "ai_tick",         data: { action, accuracy, mse, episodes, reward... } }
{ type: "bi_tick",         data: { historicalHourly, todayHourly, avgWaitSeconds... } }
{ type: "sensor_update",   data: { updates: [{id, estado, cargaActual, ...}], propagaciones: [...] } }
{ type: "traffic_update",  data: [{id, currentSpeed, jamFactor, congestionPct, ...}] }
{ type: "incidentes_update", data: [{tipo, descripcion, lat, lng, ...}] }
{ type: "config_updated",  config: {...} }
{ type: "data_status",     data: { ausa: bool, tomtom: bool, gcba: bool } }

── Mensajes del cliente → servidor ──────────────────────────
{ type: "subscribe", modules: ["iot","ai","bi"] }
```

---

## REST API

```
GET  /api/config                → configuración completa del sistema
POST /api/config                → actualizar configuración (body: JSON parcial)
GET  /api/config/reset          → devuelve config por defecto sin aplicar
GET  /api/event/:id             → datos de evento (boca | flood | marcha | pico | normal)
GET  /api/simulate/iot          → un tick IoT simulado
GET  /api/simulate/ai           → un tick IA simulado
GET  /api/sensors               → array completo de 55 sensores con estado actual
GET  /api/historico/global      → perfil horario promedio (24 valores, fuente AUSA)
GET  /api/historico/:autopista  → perfil de una autopista específica
GET  /api/traffic/live          → 12 puntos TomTom con velocidad actual
GET  /api/traffic/live/:id      → un punto TomTom específico
GET  /api/incidentes            → cortes activos GCBA (vacío si sin API key)
GET  /api/data-status           → { ausa: bool, tomtom: bool, gcba: bool }
```

---

## Configuración de parámetros

Desde la UI: **Configuración** → editar → **Guardar cambios** (se aplica en tiempo real sin reiniciar).

Directamente en archivo: editar `src/config/params.json` y reiniciar.

### Parámetros clave

```jsonc
// Sistema
"system.updateIntervalMs": 2000       // Frecuencia feed IoT (ms)
"system.logMaxLines": 50              // Líneas máx. en logs

// IA
"ai.learningRate": 0.001              // Tasa de aprendizaje DQN
"ai.gamma": 0.95                      // Factor de descuento RL
"ai.epsilon": 0.1                     // Exploración epsilon-greedy
"ai.congestionThreshold": 75          // % para declarar congestión crítica
"ai.batchSize": 64                    // Tamaño de batch

// Eventos
"events.boca.loadMultiplier": 1.8     // Multiplicador carga de tráfico
"events.boca.congestionIndex": 87     // Índice congestión 0–100

// Rerouteo
"rerouting.gridRows": 6               // Filas de la grilla
"rerouting.gridCols": 8               // Columnas
"rerouting.animationStepMs": 900      // Velocidad animación (ms)
```

---

## Variables de entorno — `.env`

```bash
TOMTOM_API_KEY=          # developer.tomtom.com — 2.500 req/día gratis
GCBA_API_KEY=            # buenosaires.gob.ar/desarrollourbano/transporte/apitransporte
PORT=3000
DATA_REFRESH_INTERVAL_MS=60000
```