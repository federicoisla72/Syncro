# Syncro — Smart City Traffic Management Dashboard

**Grupo 5 · UADE · Tendencias Tecnológicas**

## Stack

- **Backend**: Node.js + Express + WebSocket (`ws`)
- **Frontend**: HTML/CSS/JS vanilla + Chart.js
- **Configuración**: `src/config/params.json` (editable en vivo desde la UI)

## Instalación

```bash
cd syncro
npm install
npm start
```

Abrir: **http://localhost:3000**

## Módulos

| Módulo                | Descripción                                               |
| --------------------- | --------------------------------------------------------- |
| IoT / Sensores        | Feed en tiempo real de sensores por zona CABA             |
| Motor IA              | Pipeline DQN+LSTM, decisiones del agente, métricas        |
| BI / Análisis         | Volumen vehicular, análisis descriptivo/predictivo/causal |
| **Eventos críticos**  | Partido Boca, inundación, manifestación, hora pico        |
| **Rerouteo dinámico** | Dijkstra / A\* sobre grilla configurable                  |
| Configuración         | Editor en vivo de todos los parámetros                    |

## Configurar parámetros

### Desde la UI

Ir a la sección **Configuración** → editar campos → **Guardar cambios**.
Los cambios se aplican al servidor en tiempo real y se persisten en `src/config/params.json`.

### Directamente en el archivo

Editar `src/config/params.json` y reiniciar el servidor.

## Parámetros clave

```jsonc
// IA
"ai.learningRate": 0.001      // Tasa de aprendizaje DQN
"ai.gamma": 0.95              // Factor de descuento RL
"ai.epsilon": 0.1             // Exploración (epsilon-greedy)
"ai.congestionThreshold": 75  // % para declarar congestión crítica

// Eventos
"events.boca.loadMultiplier": 1.8   // Multiplicador de carga de tráfico
"events.boca.congestionIndex": 87   // Índice de congestión 0-100

// Rerouteo
"rerouting.gridRows": 6       // Filas de la grilla de intersecciones
"rerouting.gridCols": 8       // Columnas
"rerouting.animationStepMs": 900  // Velocidad de la animación

// Sistema
"system.updateIntervalMs": 2000   // Frecuencia del feed IoT (ms)
```

## WebSocket API

```
ws://localhost:3000

Mensajes entrantes:
  { type: "iot_tick",  data: { street, sensor, count, speed, zones... } }
  { type: "ai_tick",   data: { action, accuracy, mse, episodes, reward... } }
  { type: "bi_tick",   data: { historicalHourly, todayHourly, avgWaitSeconds... } }
  { type: "config_updated", config: {...} }

Mensajes salientes:
  { type: "subscribe", modules: ["iot","ai","bi"] }
```

## REST API

```
GET  /api/config          → configuración completa
POST /api/config          → actualizar configuración (body: JSON parcial)
GET  /api/event/:id       → datos de un evento (boca, flood, marcha, pico, normal)
GET  /api/simulate/iot    → un tick IoT simulado
GET  /api/simulate/ai     → un tick IA simulado
```

## Estructura del proyecto

```
syncro/
├── server.js               ← Servidor Express + WebSocket
├── package.json
├── src/
│   └── config/
│       └── params.json     ← TODOS los parámetros configurables
└── public/
    ├── index.html
    ├── styles.css
    └── app.js
```
