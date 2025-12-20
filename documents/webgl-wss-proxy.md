## WebGL Networking: WebSocket Proxy Design (Patch web-fix-005)

### Background
- WebGL builds cannot open raw TCP sockets. Unity `System.Net.Sockets` is stubbed to fail (e.g., `SocketException: Success`) in browsers.
- Desktop/mobile connects directly to UO server (`host:port` TCP). Browser must use a browser-allowed transport (WebSocket).
- Goal: keep UO server unchanged; add a WebSocket (wss) proxy that tunnels bytes 1:1 between the browser and the existing TCP shard.

### High-Level Flow
1) Browser WebGL client connects to `wss://proxy.example.com/uo`.
2) Proxy accepts WebSocket, opens TCP to UO server `host:port`.
3) Proxy forwards binary frames -> TCP stream, and TCP bytes -> WebSocket binary frames.
4) UO server remains unaware; packet format unchanged.

### Client Changes (Unity WebGL)
- In `NetClient` (or equivalent):
  - `#if UNITY_WEBGL`: use a WebSocket client (binary, async) instead of `Socket`.
  - Connect to configurable `wss://proxy-host/uo`.
  - On message (binary frame), feed bytes into existing packet parser.
  - On send, write to WebSocket as binary frame.
  - Add clear errors for WS connect/close and timeouts.
- `#else`: keep existing TCP `Socket` path unchanged.

### Proxy Design Goals
- Minimal state; pure byte forwarding.
- TLS-terminated (wss) to avoid mixed-content blocks.
- Backpressure-aware to prevent memory bloat.
- Health checks and metrics for ops.
- Easy to deploy (containerized) and scale (LB in front).

### Recommended Implementation (Node.js)
- Libraries: `ws` for WebSocket, native `net` for TCP.
- Deployment: container image with env-configurable upstream host/port.
- Backpressure:
  - Pause WS when TCP buffer is full (`socket.write` returns false).
  - Pause TCP when WS buffer builds (`ws._socket.write` backpressure).
  - Resume on `'drain'` events.
- Timeouts:
  - Idle timeout (e.g., 120s) on both legs.
  - Connection timeout (e.g., 10s) to upstream TCP.
- Limits:
  - Max payload size (e.g., 1MB per frame) to avoid abuse.
  - Optional IP allowlist.
- Logging/metrics:
  - Connect/disconnect events, bytes forwarded, errors.
  - Health endpoint (`/healthz`) for LB.

### Sample Node.js Proxy (Standalone - Production)

**Note:** For local development, use the [Combined Dev Server](#combined-dev-server-recommended) above to avoid CORS issues.

This standalone proxy is designed to run behind a reverse proxy (nginx/ALB) in production:

```js
import http from 'http';
import net from 'net';
import { WebSocketServer } from 'ws';

const TCP_HOST = process.env.UO_HOST || '101.43.75.68';
const TCP_PORT = parseInt(process.env.UO_PORT || '2593', 10);
const PORT = parseInt(process.env.PORT || '8443', 10);
const MAX_PAYLOAD = 1024 * 1024; // 1 MB

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') { res.writeHead(200); res.end('ok'); return; }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({
  server,
  path: '/uo',
  maxPayload: MAX_PAYLOAD,
  // In production, configure verifyClient to allow your domain origins
  verifyClient: (info) => {
    const origin = info.origin;
    const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [];
    return allowedOrigins.length === 0 || allowedOrigins.includes(origin);
  }
});

wss.on('connection', (ws, req) => {
  console.log(`[WS] New connection from ${req.socket.remoteAddress}`);
  
  const upstream = net.createConnection({ host: TCP_HOST, port: TCP_PORT }, () => {
    console.log(`[TCP] Connected to ${TCP_HOST}:${TCP_PORT}`);
  });
  
  let closed = false;

  const closeBoth = (code, reason) => {
    if (closed) return;
    closed = true;
    try { upstream.destroy(); } catch {}
    try { ws.close(code, reason); } catch {}
    console.log(`[WS] Connection closed: ${reason || 'normal'}`);
  };

  ws.on('message', (data) => {
    if (!upstream.writable) return closeBoth(1011, 'upstream not writable');
    if (!upstream.write(data)) ws._socket.pause();
  });

  upstream.on('drain', () => ws._socket.resume());

  upstream.on('data', (chunk) => {
    if (ws.readyState !== ws.OPEN) return closeBoth();
    ws.send(chunk, { binary: true }, (err) => { 
      if (err) closeBoth(1011, 'send error'); 
    });
  });

  ws.on('close', () => closeBoth());
  upstream.on('close', () => closeBoth());

  ws.on('error', (err) => {
    console.error('[WS] Error:', err);
    closeBoth(1011, 'ws error');
  });
  
  upstream.on('error', (err) => {
    console.error('[TCP] Error:', err);
    closeBoth(1011, 'upstream error');
  });
});

server.listen(PORT, () => console.log(`WS proxy listening on ${PORT}`));
```

### CORS Considerations

**The Problem:**
- Browsers enforce CORS (Cross-Origin Resource Sharing) for WebSocket connections.
- If the Unity WebGL client runs on `http://localhost:8080` and the WSS proxy runs on `wss://localhost:8443`, they are **different origins** (different ports = different origins).
- The browser will block the WebSocket connection unless CORS is properly configured.

**Solutions:**

1. **Same-Origin Setup (Recommended for Dev & Production)**
   - Serve Unity static files and WebSocket from the **same port/origin**.
   - Use a combined server or reverse proxy (nginx/Caddy) that:
     - Serves Unity build files on `/`
     - Handles WebSocket connections on `/ws` (or `/uo`)
   - Client connects to `wss://localhost:8080/ws` → same origin → **no CORS needed**.

2. **CORS Headers (Alternative for Dev)**
   - If you must use different ports, configure the WSS proxy to allow your dev origin:
     ```javascript
     const wss = new WebSocketServer({
       server,
       verifyClient: (info) => {
         const origin = info.origin;
         // Allow localhost origins in dev
         return origin === 'http://localhost:8080' || 
                origin === 'http://127.0.0.1:8080';
       }
     });
     ```
   - **Note:** WebSocket CORS is enforced during the handshake via `verifyClient`, not HTTP headers.

3. **Browser Flags (Dev Only, Not Recommended)**
   - Chrome: `--disable-web-security --user-data-dir=/tmp/chrome-dev`
   - **Never use in production**; only for quick local testing.

### Combined Dev Server (Recommended)

For local development, use a single Node.js server that serves both Unity files and WebSocket:

```js
import express from 'express';
import { WebSocketServer } from 'ws';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 8080;
const TCP_HOST = process.env.UO_HOST || '101.43.75.68';
const TCP_PORT = parseInt(process.env.UO_PORT || '2593', 10);

// Serve Unity WebGL build files
app.use(express.static(path.join(__dirname, 'unity-build')));

// Health check
app.get('/healthz', (req, res) => {
  res.status(200).send('ok');
});

const server = app.listen(PORT, () => {
  console.log(`Dev server: http://localhost:${PORT}`);
  console.log(`Unity build served from: ${path.join(__dirname, 'unity-build')}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws`);
});

// WebSocket server on same port (same origin = no CORS)
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  console.log(`[WS] New connection from ${req.socket.remoteAddress}`);
  
  const upstream = net.createConnection({ host: TCP_HOST, port: TCP_PORT }, () => {
    console.log(`[TCP] Connected to ${TCP_HOST}:${TCP_PORT}`);
  });
  
  let closed = false;
  
  const closeBoth = (code, reason) => {
    if (closed) return;
    closed = true;
    try { upstream.destroy(); } catch {}
    try { ws.close(code, reason); } catch {}
    console.log(`[WS] Connection closed: ${reason || 'normal'}`);
  };
  
  ws.on('message', (data) => {
    if (!upstream.writable) return closeBoth(1011, 'upstream not writable');
    if (!upstream.write(data)) ws._socket.pause();
  });
  
  upstream.on('drain', () => ws._socket.resume());
  
  upstream.on('data', (chunk) => {
    if (ws.readyState !== ws.OPEN) return closeBoth();
    ws.send(chunk, { binary: true }, (err) => {
      if (err) closeBoth(1011, 'send error');
    });
  });
  
  ws.on('close', () => closeBoth());
  upstream.on('close', () => closeBoth());
  
  ws.on('error', (err) => {
    console.error('[WS] Error:', err);
    closeBoth(1011, 'ws error');
  });
  
  upstream.on('error', (err) => {
    console.error('[TCP] Error:', err);
    closeBoth(1011, 'upstream error');
  });
});
```

**Usage:**
1. Place Unity WebGL build in `./unity-build/`
2. Run: `node dev-server.js`
3. Open browser: `http://localhost:8080`
4. Unity client connects to `ws://localhost:8080/ws` (same origin → no CORS)

### Deployment & Ops

**Production Setup:**
- Run behind an HTTPS/WSS terminator (nginx/ALB/Cloudflare). Ensure `wss://` is reachable from the game page origin; configure CORS/WS upgrade accordingly.
- Use environment variables for `UO_HOST`, `UO_PORT`, `PORT`.
- Add probes:
  - HTTP GET `/healthz` -> 200 OK
  - Optional TCP probe to upstream shard from within the pod/VM.
- Scaling:
  - Stateless; scale horizontally behind a load balancer.
  - Consider session affinity (WS is stateful per connection; LB just needs to keep TCP for handshake—WS upgrade then stays on the same node).
  - Autoscale on CPU and connection count.
- Security:
  - Prefer `wss://` (TLS) to avoid mixed content.
  - Optional IP allowlist/rate-limit at LB or proxy.
  - If you use Cloudflare, enable WS and set idle timeout high enough (e.g., 2–5 minutes) or use keepalives.

**Production Reverse Proxy Example (nginx):**
```nginx
server {
    listen 443 ssl;
    server_name yourdomain.com;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    # Serve Unity WebGL build
    location / {
        root /var/www/unity-build;
        try_files $uri $uri/ /index.html;
    }
    
    # Proxy WebSocket to WSS backend
    location /ws {
        proxy_pass http://localhost:8443;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### Client Configuration

**Unity WebGL Client:**
- Expose proxy endpoint in settings:
  - **Dev:** `ws://localhost:8080/ws` (combined dev server, same origin)
  - **Production:** `wss://yourdomain.com/ws` (behind reverse proxy, same origin)
- Keep server IP/port only for native builds (desktop/mobile); on WebGL, use WSS URL.
- Surface clear error messages for WS connect failures:
  - CORS errors (shouldn't happen with same-origin setup)
  - TLS/certificate errors
  - 404 on WebSocket path
  - Connection timeout
  - Upstream server unreachable

**Example Unity C# Code:**
```csharp
#if UNITY_WEBGL && !UNITY_EDITOR
    // WebGL: Use WebSocket
    string wsUrl = Application.isEditor 
        ? "ws://localhost:8080/ws"  // Dev
        : "wss://yourdomain.com/ws"; // Production
    // Connect via WebSocket library
#else
    // Desktop/Mobile: Use TCP Socket
    Socket socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
    socket.Connect(host, port);
#endif
```

### Performance Notes
- The proxy is byte-for-byte; latency adds only one WS frame hop.
- For large packets, binary frames avoid base64 overhead.
- Backpressure handling prevents proxy memory blow-up under slow clients.

### Checklist to Go Live

**Development:**
- [ ] Set up combined dev server (serves Unity build + WebSocket on same port).
- [ ] Test WebSocket connection from Unity WebGL client (`ws://localhost:8080/ws`).
- [ ] Verify no CORS errors (same origin = no CORS needed).
- [ ] Test login flow; verify packets flow correctly.

**Production:**
- [ ] Deploy standalone proxy (container) with env vars for UO host/port.
- [ ] Put proxy behind HTTPS/WSS reverse proxy (nginx/ALB/Cloudflare) with correct upgrade config.
- [ ] Configure reverse proxy to serve Unity build files from same domain as WebSocket.
- [ ] Set WebGL client to use WSS in `NetClient` under `#if UNITY_WEBGL`.
- [ ] Test connect/login; verify no `SocketException`.
- [ ] Monitor proxy logs: connects, closes, errors, bytes.
- [ ] Set up health checks and alerting.

