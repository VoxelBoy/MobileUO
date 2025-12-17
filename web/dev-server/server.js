import express from 'express';
import { WebSocketServer } from 'ws';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';

// Get __dirname equivalent in ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Environment configuration
const PORT = parseInt(process.env.PORT || '8080', 10);
// const UO_HOST = process.env.UO_HOST || '101.43.75.68';
const UO_HOST = process.env.UO_HOST || '127.0.0.1';
const UO_PORT = parseInt(process.env.UO_PORT || '2593', 10);
const UNITY_BUILD_PATH = process.env.UNITY_BUILD_PATH || 
  path.join(__dirname, '../UO_land_of_maple_client2025/Ultima Online Classic/web_client_decompression_fallback');
// const GAME_FILES_PATH = process.env.GAME_FILES_PATH || 
//   path.join(__dirname, '../UO_land_of_maple_client2025/Ultima Online Classic');
const GAME_FILES_PATH = process.env.GAME_FILES_PATH || 
  path.join(__dirname, '../../../UO-Adventures-Dev/ClassicUO');


// Logging utility
function log(category, message, ...args) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [${category}]`, message, ...args);
}

// Initialize Express app
const app = express();

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    log('HTTP', `${req.method} ${req.path} ${res.statusCode} ${duration}ms`);
  });
  next();
});

// Health check endpoint
app.get('/healthz', (req, res) => {
  res.status(200).send('ok');
});

// Handle directory listing for /game-files/
app.get('/game-files/', async (req, res) => {
  try {
    const files = await fs.readdir(GAME_FILES_PATH);
    const gameFiles = files.filter(f => {
      const ext = path.extname(f).toLowerCase();
      return ['.mul', '.uop', '.idx', '.def', '.enu', '.txt', '.rle'].includes(ext);
    }).sort();
    
    // HTML escape function
    const escapeHtml = (str) => {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    };
    
    // URL encode for href
    const urlEncode = (str) => encodeURIComponent(str);
    
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>UO Game Files</title>
          <style>
            body { font-family: monospace; padding: 20px; }
            h1 { color: #333; }
            ul { list-style: none; padding: 0; }
            li { padding: 5px; }
            a { color: #0066cc; text-decoration: none; }
            a:hover { text-decoration: underline; }
            .count { color: #666; margin-top: 10px; }
          </style>
        </head>
        <body>
          <h1>UO Game Files</h1>
          <p>Available game data files:</p>
          <ul>
            ${gameFiles.map(f => `<li><a href="/game-files/${urlEncode(f)}">${escapeHtml(f)}</a></li>`).join('\n')}
          </ul>
          <p class="count">Total: ${gameFiles.length} files</p>
          <p><small>Access files directly: <code>http://localhost:${PORT}/game-files/&lt;filename&gt;</code></small></p>
        </body>
      </html>
    `;
    res.set('Content-Type', 'text/html');
    res.send(html);
  } catch (err) {
    log('ERROR', `Failed to read game files directory: ${err.message}`);
    res.status(500).send('Error reading game files directory');
  }
});

// Serve UO game data files from /game-files/*
app.use('/game-files', express.static(GAME_FILES_PATH, {
  dotfiles: 'ignore',
  index: false,
  setHeaders: (res, filePath) => {
    // Set appropriate headers for binary files
    const ext = path.extname(filePath).toLowerCase();
    if (['.mul', '.uop', '.idx'].includes(ext)) {
      res.set('Content-Type', 'application/octet-stream');
    }
    // Enable CORS for cross-origin requests (though same-origin should handle it)
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET');
  }
}));

// Handle 404 for game files (only if static middleware didn't serve a file)
app.use('/game-files', (req, res) => {
  log('HTTP', `Game file not found: ${req.path}`);
  res.status(404).json({ 
    error: 'File not found',
    path: req.path,
    message: `The requested file '${req.path.replace('/game-files/', '')}' was not found.`,
    hint: 'Access /game-files/ to see available files'
  });
});

// Serve Unity WebGL build files (must be last to act as catch-all)
app.use(express.static(UNITY_BUILD_PATH, {
  dotfiles: 'ignore',
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    // Set proper MIME types for Unity WebGL files
    if (ext === '.unityweb') {
      res.set('Content-Type', 'application/octet-stream');
    } else if (ext === '.wasm') {
      res.set('Content-Type', 'application/wasm');
    } else if (ext === '.js') {
      res.set('Content-Type', 'application/javascript');
    }
    // Enable CORS
    res.set('Access-Control-Allow-Origin', '*');
  }
}));

// Start HTTP server
const server = app.listen(PORT, () => {
  log('SERVER', `🚀 Combined Dev Server started`);
  log('SERVER', `- HTTP Server: http://localhost:${PORT}`);
  log('SERVER', `- Unity Build: http://localhost:${PORT}/`);
  log('SERVER', `- Game Files: http://localhost:${PORT}/game-files/`);
  log('SERVER', `- WebSocket: ws://localhost:${PORT}/ws`);
  log('SERVER', `- Health Check: http://localhost:${PORT}/healthz`);
  log('SERVER', `- UO Server Proxy: ${UO_HOST}:${UO_PORT}`);
  log('SERVER', '');
  log('SERVER', `Unity build path: ${UNITY_BUILD_PATH}`);
  log('SERVER', `Game files path: ${GAME_FILES_PATH}`);
});

// WebSocket server configuration
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 1024 * 1024, // 1 MB max payload
});

// Connection counter for logging
let connectionCounter = 0;

// WebSocket connection handler
wss.on('connection', (ws, req) => {
  const connId = ++connectionCounter;
  const clientIp = req.socket.remoteAddress;
  
  log('WS', `[${connId}] New WebSocket connection from ${clientIp}`);
  
  // Create TCP connection to UO server
  const upstream = net.createConnection({
    host: UO_HOST,
    port: UO_PORT,
    timeout: 10000 // 10 second connection timeout
  }, () => {
    log('TCP', `[${connId}] Connected to UO server ${UO_HOST}:${UO_PORT}`);
  });
  
  let closed = false;
  let bytesFromClient = 0;
  let bytesToClient = 0;
  
  // Cleanup function
  const closeBoth = (code, reason) => {
    if (closed) return;
    closed = true;
    
    try {
      upstream.destroy();
    } catch (err) {
      // Ignore errors on close
    }
    
    try {
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
        ws.close(code, reason);
      }
    } catch (err) {
      // Ignore errors on close
    }
    
    log('WS', `[${connId}] Connection closed: ${reason || 'normal'} (sent: ${bytesFromClient} bytes, received: ${bytesToClient} bytes)`);
  };
  
  // WebSocket message handler (client → server)
  ws.on('message', (data) => {
    if (closed) return;
    
    if (!upstream.writable) {
      log('TCP', `[${connId}] Upstream not writable, closing connection`);
      return closeBoth(1011, 'upstream not writable');
    }
    
    bytesFromClient += data.length;
    
    // Write to TCP socket with backpressure handling
    const flushed = upstream.write(data);
    if (!flushed) {
      // Pause WebSocket if TCP buffer is full
      if (ws._socket && ws._socket.pause) {
        ws._socket.pause();
        log('TCP', `[${connId}] Backpressure: paused WebSocket`);
      }
    }
  });
  
  // TCP drain handler (resume WebSocket after backpressure)
  upstream.on('drain', () => {
    if (ws._socket && ws._socket.resume) {
      ws._socket.resume();
      log('TCP', `[${connId}] Backpressure: resumed WebSocket`);
    }
  });
  
  // TCP data handler (server → client)
  upstream.on('data', (chunk) => {
    if (closed) return;
    
    if (ws.readyState !== ws.OPEN) {
      log('WS', `[${connId}] WebSocket not open, closing connection`);
      return closeBoth(1011, 'websocket not open');
    }
    
    bytesToClient += chunk.length;
    
    // Send binary data to WebSocket
    ws.send(chunk, { binary: true }, (err) => {
      if (err) {
        log('WS', `[${connId}] Send error: ${err.message}`);
        closeBoth(1011, 'send error');
      }
    });
  });
  
  // WebSocket close handler
  ws.on('close', (code, reason) => {
    log('WS', `[${connId}] WebSocket closed by client: ${code} ${reason}`);
    closeBoth(code, 'client closed');
  });
  
  // WebSocket error handler
  ws.on('error', (err) => {
    log('WS', `[${connId}] WebSocket error: ${err.message}`);
    closeBoth(1011, 'websocket error');
  });
  
  // TCP close handler
  upstream.on('close', (hadError) => {
    log('TCP', `[${connId}] TCP connection closed${hadError ? ' with error' : ''}`);
    closeBoth(1011, 'upstream closed');
  });
  
  // TCP error handler
  upstream.on('error', (err) => {
    log('TCP', `[${connId}] TCP error: ${err.message}`);
    closeBoth(1011, 'upstream error');
  });
  
  // TCP timeout handler
  upstream.on('timeout', () => {
    log('TCP', `[${connId}] TCP connection timeout`);
    closeBoth(1011, 'upstream timeout');
  });
});

// WebSocket server error handler
wss.on('error', (err) => {
  log('WS', `WebSocket server error: ${err.message}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  log('SERVER', 'SIGTERM received, shutting down gracefully');
  server.close(() => {
    log('SERVER', 'HTTP server closed');
    wss.close(() => {
      log('SERVER', 'WebSocket server closed');
      process.exit(0);
    });
  });
});

process.on('SIGINT', () => {
  log('SERVER', 'SIGINT received, shutting down gracefully');
  server.close(() => {
    log('SERVER', 'HTTP server closed');
    wss.close(() => {
      log('SERVER', 'WebSocket server closed');
      process.exit(0);
    });
  });
});

// Uncaught exception handler
process.on('uncaughtException', (err) => {
  log('ERROR', `Uncaught exception: ${err.message}`);
  console.error(err.stack);
  process.exit(1);
});

// Unhandled promise rejection handler
process.on('unhandledRejection', (reason, promise) => {
  log('ERROR', `Unhandled promise rejection at: ${promise}, reason: ${reason}`);
  process.exit(1);
});

