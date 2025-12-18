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
const GAME_FILES_PATH_LAND_OF_MAPLE = process.env.GAME_FILES_PATH_LAND_OF_MAPLE || 
  path.join(__dirname, '../UO_land_of_maple_client2025/Ultima Online Classic');
const GAME_FILES_PATH_UO_ADVENTURE = process.env.GAME_FILES_PATH_UO_ADVENTURE || 
  path.join(__dirname, '../../../UO-Adventures-Dev/ClassicUO');

// Game files configuration: maps sub-path to file system path
// To add a new game file path, simply add an entry here
const GAME_FILES_CONFIG = {
  'uoadventure': {
    path: GAME_FILES_PATH_UO_ADVENTURE,
    name: 'UO Adventure'
  },
  'landofmaple': {
    path: GAME_FILES_PATH_LAND_OF_MAPLE,
    name: 'Land of Maple'
  }
  // Add more game file paths here as needed:
  // 'newserver': {
  //   path: process.env.GAME_FILES_PATH_NEW_SERVER || path.join(__dirname, '../path/to/files'),
  //   name: 'New Server Name'
  // }
};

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

// Setup routes for each game file path
Object.entries(GAME_FILES_CONFIG).forEach(([subPath, config]) => {
  const routePath = `/game-files/${subPath}`;
  
  // Directory listing endpoint
  app.get(routePath, async (req, res) => {
    try {
      const files = await fs.readdir(config.path);
      const gameFiles = files.filter(f => {
        const ext = path.extname(f).toLowerCase();
        return ['.mul', '.uop', '.idx', '.def', '.enu', '.txt', '.rle'].includes(ext);
      }).sort();
      
      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <title>${escapeHtml(config.name)} - UO Game Files</title>
            <style>
              body { font-family: monospace; padding: 20px; }
              h1 { color: #333; }
              ul { list-style: none; padding: 0; }
              li { padding: 5px; }
              a { color: #0066cc; text-decoration: none; }
              a:hover { text-decoration: underline; }
              .count { color: #666; margin-top: 10px; }
              .back-link { margin-bottom: 20px; }
            </style>
          </head>
          <body>
            <div class="back-link"><a href="/game-files/">← Back to Game Files Index</a></div>
            <h1>${escapeHtml(config.name)} - UO Game Files</h1>
            <p>Available game data files:</p>
            <ul>
              ${gameFiles.map(f => `<li><a href="${routePath}/${urlEncode(f)}">${escapeHtml(f)}</a></li>`).join('\n')}
            </ul>
            <p class="count">Total: ${gameFiles.length} files</p>
            <p><small>Access files directly: <code>http://localhost:${PORT}${routePath}/&lt;filename&gt;</code></small></p>
          </body>
        </html>
      `;
      res.set('Content-Type', 'text/html');
      res.send(html);
    } catch (err) {
      log('ERROR', `Failed to read game files directory for ${subPath}: ${err.message}`);
      res.status(500).send(`Error reading game files directory: ${err.message}`);
    }
  });
  
  // Static file serving
  app.use(routePath, express.static(config.path, {
    dotfiles: 'ignore',
    index: false,
    setHeaders: (res, filePath) => {
      // Set appropriate headers for binary files
      const ext = path.extname(filePath).toLowerCase();
      if (['.mul', '.uop', '.idx'].includes(ext)) {
        res.set('Content-Type', 'application/octet-stream');
      }
      // Enable CORS for cross-origin requests
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Access-Control-Allow-Methods', 'GET');
    }
  }));
  
  // 404 handler for this path
  app.use(routePath, (req, res) => {
    log('HTTP', `Game file not found: ${req.path}`);
    res.status(404).json({ 
      error: 'File not found',
      path: req.path,
      message: `The requested file '${req.path.replace(routePath + '/', '')}' was not found.`,
      hint: `Access ${routePath} to see available files`
    });
  });
});

// Game files index page (lists all available game file paths)
app.get('/game-files/', (req, res) => {
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>UO Game Files - Index</title>
        <style>
          body { font-family: monospace; padding: 20px; }
          h1 { color: #333; }
          ul { list-style: none; padding: 0; }
          li { padding: 10px; margin: 5px 0; background: #f5f5f5; border-radius: 4px; }
          a { color: #0066cc; text-decoration: none; font-weight: bold; }
          a:hover { text-decoration: underline; }
          .description { color: #666; font-size: 0.9em; margin-top: 5px; }
        </style>
      </head>
      <body>
        <h1>UO Game Files - Server Index</h1>
        <p>Select a game server to browse available files:</p>
        <ul>
          ${Object.entries(GAME_FILES_CONFIG).map(([subPath, config]) => 
            `<li><a href="/game-files/${urlEncode(subPath)}">${escapeHtml(config.name)}</a><div class="description">Path: <code>/game-files/${escapeHtml(subPath)}</code></div></li>`
          ).join('\n')}
        </ul>
        <p><small>Total servers: ${Object.keys(GAME_FILES_CONFIG).length}</small></p>
      </body>
    </html>
  `;
  res.set('Content-Type', 'text/html');
  res.send(html);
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
  log('SERVER', `- Game Files Index: http://localhost:${PORT}/game-files/`);
  Object.entries(GAME_FILES_CONFIG).forEach(([subPath, config]) => {
    log('SERVER', `  - ${config.name}: http://localhost:${PORT}/game-files/${subPath}/`);
  });
  log('SERVER', `- WebSocket: ws://localhost:${PORT}/ws`);
  log('SERVER', `  (supports query params: ?host=<address>&port=<port>)`);
  log('SERVER', `- Health Check: http://localhost:${PORT}/healthz`);
  log('SERVER', `- UO Server Proxy (default): ${UO_HOST}:${UO_PORT}`);
  log('SERVER', `  (can be overridden via WebSocket query parameters)`);
  log('SERVER', '');
  log('SERVER', `Unity build path: ${UNITY_BUILD_PATH}`);
  Object.entries(GAME_FILES_CONFIG).forEach(([subPath, config]) => {
    log('SERVER', `Game files [${subPath}]: ${config.path}`);
  });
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
  
  // Extract UO server address and port from query parameters
  // Format: ws://localhost:8080/ws?host=127.0.0.1&port=2593
  const url = new URL(req.url, `http://${req.headers.host}`);
  let uoHost = url.searchParams.get('host') || UO_HOST;
  let uoPort = parseInt(url.searchParams.get('port') || UO_PORT, 10);
  
  // Validate port
  if (isNaN(uoPort) || uoPort < 1 || uoPort > 65535) {
    log('WS', `[${connId}] Invalid UO port: ${url.searchParams.get('port')}, using default: ${UO_PORT}`);
    uoPort = UO_PORT;
  }
  
  log('WS', `[${connId}] New WebSocket connection from ${clientIp}`);
  log('WS', `[${connId}] UO server target: ${uoHost}:${uoPort} (from query: ${url.searchParams.has('host') ? 'yes' : 'no'})`);
  
  // Create TCP connection to UO server
  const upstream = net.createConnection({
    host: uoHost,
    port: uoPort,
    timeout: 10000 // 10 second connection timeout (only for initial handshake)
  }, () => {
    log('TCP', `[${connId}] Connected to UO server ${uoHost}:${uoPort}`);
    // After connection, set a longer idle timeout (2 minutes)
    upstream.setTimeout(120000); // 120 seconds = 2 minutes idle timeout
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
    
    // Reset idle timeout on activity
    upstream.setTimeout(120000); // Reset to 2 minutes
    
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
    
    // Reset idle timeout on activity
    upstream.setTimeout(120000); // Reset to 2 minutes
    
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

