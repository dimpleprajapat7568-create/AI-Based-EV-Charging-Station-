const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');
const WebSocket = require('ws');
const express = require('express');

const app = express();
const PORT = 3000;

// Serial port: the server looks for the Arduino by itself.
// If it can't find one it falls back to DEFAULT_SERIAL_PORT.
// To force a port:  set SERIAL_PORT=COM12 && node Server.js
const DEFAULT_SERIAL_PORT = 'COM12';
const ARDUINO_VENDOR_IDS = ['2341', '2a03', '1a86', '0403', '10c4']; // Arduino, CH340, FTDI, CP210x

// Passcode for the hidden control menu (same one you type on the website).
// To change it:  set ADMIN_PIN=1234 && node Server.js
const ADMIN_PIN = process.env.ADMIN_PIN || '5499';

// Commands that ANY visitor's page may send (the normal customer buttons)
const PUBLIC_CMD = /^(CMD_START|CMD_STOP|CMD_PAY:([1-9]\d?|1[0-7]\d|180))$/;

// Commands that need the passcode (hidden control menu)
const ADMIN_CMD = /^(CMD_START|CMD_STOP|CMD_PAY:\d{1,4}|CMD_VEHICLE_ON|CMD_VEHICLE_OFF|CMD_VEHICLE_AUTO|CMD_RFID_OK(:\d{1,4})?|CMD_RFID_DENY|CMD_RESET|CMD_MSG:.*|CMD_MSG_CLEAR|CMD_LCD:.*|CMD_LCD_CLEAR)$/;

app.use(express.json());
app.use(express.static(__dirname));

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log('-----------------------------------');
  console.log('Dashboard running!');
  console.log('On this computer : http://localhost:3000');
  console.log('Find your laptop IP below and use it on your phone');
  console.log('-----------------------------------');

  const { networkInterfaces } = require('os');
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log('Phone browser: http://' + net.address + ':3000');
      }
    }
  }
  console.log('-----------------------------------');
});

const wss = new WebSocket.Server({ server });

// Keepalive heartbeat to detect disconnected or sleeping clients
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.isAlive === false) return client.terminate();
    client.isAlive = false;
    try { client.ping(); } catch (e) {}
  });
}, 30000);

wss.on('close', () => clearInterval(heartbeatInterval));

// Station state cache (replayed to newly connected browsers so they immediately sync)
const stationState = {
  vehicle: 'VEHICLE_REMOVED',
  session: 'CHARGING_STOPPED',
  card: null,
  lastData: null
};

// Global / IP-based admin brute-force tracking
const failedAttempts = new Map(); // ip -> { count, lockUntil }

function getClientIp(req) {
  if (!req) return '127.0.0.1';
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return fwd.split(',')[0].trim();
  return req.socket ? req.socket.remoteAddress : '127.0.0.1';
}

// ================= SERIAL (ARDUINO) =================

let serial = null;
let reconnectTimer = null;

async function findPort() {
  if (process.env.SERIAL_PORT) return process.env.SERIAL_PORT;

  try {
    const ports = await SerialPort.list();
    const hit = ports.find(
      (p) => p.vendorId && ARDUINO_VENDOR_IDS.includes(p.vendorId.toLowerCase())
    );
    if (hit) return hit.path;
  } catch (err) {
    console.log('Could not list serial ports:', err.message);
  }

  return DEFAULT_SERIAL_PORT;
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectSerial();
  }, 3000);
}

async function connectSerial() {
  const path = await findPort();
  console.log('Opening serial port ' + path + ' ...');

  const port = new SerialPort({ path, baudRate: 9600, autoOpen: false });

  port.on('error', (err) => {
    console.log('Serial error:', err.message);
  });

  port.on('close', () => {
    console.log('Serial port closed');
    if (serial === port) serial = null;
    scheduleReconnect();
  });

  // Send data from Arduino to all browser clients
  const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));
  parser.on('data', (line) => {
    const msg = line.trim();
    if (!msg) return;
    console.log('Arduino says:', msg);

    // Update station state cache
    if (msg === 'SYSTEM_READY') {
      stationState.vehicle = 'VEHICLE_REMOVED';
      stationState.session = 'CHARGING_STOPPED';
      stationState.card = null;
      stationState.lastData = null;
    } else if (msg === 'VEHICLE_DETECTED') {
      stationState.vehicle = 'VEHICLE_DETECTED';
    } else if (msg === 'VEHICLE_REMOVED') {
      stationState.vehicle = 'VEHICLE_REMOVED';
      stationState.session = 'CHARGING_STOPPED';
      stationState.card = null;
    } else if (msg.startsWith('CHARGING_STARTED:')) {
      stationState.session = msg;
    } else if (msg === 'CHARGING_STOPPED' || msg === 'TIME_COMPLETED') {
      stationState.session = 'CHARGING_STOPPED';
    } else if (msg.startsWith('CARD_SCANNED:')) {
      stationState.card = msg;
    } else if (msg.startsWith('DATA:')) {
      stationState.lastData = msg;
    }

    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  });

  port.open((err) => {
    if (err) {
      console.log('Serial error: ' + err.message + ' - trying again in 3 seconds');
      scheduleReconnect();
      return;
    }
    serial = port;
    console.log('Arduino connected on ' + path);
  });
}

connectSerial();

// ================= BROWSER COMMANDS =================

wss.on('connection', (ws, req) => {
  const clientIp = getClientIp(req);
  console.log('Browser connected from', clientIp);

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  // Sync current station state to the newly connected browser
  if (stationState.vehicle === 'VEHICLE_DETECTED') {
    ws.send('VEHICLE_DETECTED');
  }
  if (stationState.card) {
    ws.send(stationState.card);
  }
  if (stationState.session && stationState.session.startsWith('CHARGING_STARTED:')) {
    ws.send(stationState.session);
  }
  if (stationState.lastData) {
    ws.send(stationState.lastData);
  }

  // Tell only this browser why a command was refused (shows in the admin feed)
  const reject = (reason) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send('REJECTED:' + String(reason).slice(0, 40));
    }
  };

  ws.on('message', (message) => {
    let cmd = message.toString().trim();
    let isAdmin = false;

    // Hidden menu commands arrive as  ADMIN:<passcode>:<command>
    if (cmd.startsWith('ADMIN:')) {
      const ipEntry = failedAttempts.get(clientIp) || { count: 0, lockUntil: 0 };
      if (Date.now() < ipEntry.lockUntil) {
        reject('LOCKED');
        return;
      }

      const parts = cmd.split(':');
      const pin = parts[1];
      cmd = parts.slice(2).join(':');

      if (pin !== ADMIN_PIN) {
        console.log(`Wrong admin passcode attempt from ${clientIp}`);
        ipEntry.count++;
        if (ipEntry.count >= 5) {
          ipEntry.lockUntil = Date.now() + 30000;
          ipEntry.count = 0;
          console.log(`IP ${clientIp} locked out for 30s`);
        }
        failedAttempts.set(clientIp, ipEntry);
        reject('BAD_PIN');
        return;
      }

      // Success: reset failures
      ipEntry.count = 0;
      ipEntry.lockUntil = 0;
      failedAttempts.set(clientIp, ipEntry);
      isAdmin = true;
    }

    const allowed = isAdmin ? ADMIN_CMD.test(cmd) : PUBLIC_CMD.test(cmd);

    if (!allowed) {
      console.log('Blocked command:', cmd);
      reject(cmd);
      return;
    }

    if (!serial || !serial.isOpen) {
      console.log('Arduino not connected - command not sent:', cmd);
      reject('SERIAL_OFFLINE');
      return;
    }

    console.log((isAdmin ? 'ADMIN command: ' : 'Command from browser: ') + cmd);

    serial.write(cmd + '\n', (err) => {
      if (err) console.log('Write error:', err.message);
    });
  });
});
