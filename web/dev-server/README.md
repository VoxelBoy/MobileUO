# MobileUO Dev Server

Combined development server for Unity WebGL build, game file downloads, and WebSocket proxy.

## Features

- ✅ Serves Unity WebGL build files (HTML, JS, WASM)
- ✅ Provides HTTP downloads for UO game data files (.mul, .uop, .idx, etc.)
- ✅ WebSocket proxy to UO game server (bypasses browser TCP socket limitations)
- ✅ Single-origin setup (no CORS issues)
- ✅ Backpressure handling for reliable data transfer
- ✅ Connection logging and error handling
- ✅ Health check endpoint

## Installation

1. Navigate to the dev-server directory:
```bash
cd web/dev-server
```

2. Install dependencies:
```bash
npm install
```

## Usage

### Start the server:
```bash
npm start
```

### Start with auto-reload (Node.js 18+):
```bash
npm run dev
```

The server will start on port 8080 by default. You'll see:
```
🚀 Combined Dev Server started
- HTTP Server: http://localhost:8080
- Unity Build: http://localhost:8080/
- Game Files: http://localhost:8080/game-files/
- WebSocket: ws://localhost:8080/ws
- Health Check: http://localhost:8080/healthz
- UO Server Proxy: 101.43.75.68:2593
```

## Access Points

### Unity WebGL Client
Open your browser to:
```
http://localhost:8080/
```

### Game File Downloads
Files are available at:
```
http://localhost:8080/game-files/<filename>
```

Examples:
- `http://localhost:8080/game-files/anim.mul`
- `http://localhost:8080/game-files/art.mul`
- `http://localhost:8080/game-files/Cliloc.enu`

### WebSocket Connection
For game networking (when Unity client implements WebSocket):
```
ws://localhost:8080/ws
```

### Health Check
```
http://localhost:8080/healthz
```
Returns `200 OK` if server is running.

## Environment Variables

You can configure the server using environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8080` | HTTP server port |
| `UO_HOST` | `101.43.75.68` | UO game server hostname |
| `UO_PORT` | `2593` | UO game server port |
| `UNITY_BUILD_PATH` | `../UO_land_of_maple_client2025/Ultima Online Classic/web_client_decompression_fallback` | Path to Unity WebGL build |
| `GAME_FILES_PATH` | `../UO_land_of_maple_client2025/Ultima Online Classic` | Path to UO game data files |

### Example with custom configuration:
```bash
PORT=9000 UO_HOST=myserver.com UO_PORT=2593 npm start
```

## Unity Client Configuration

To use this dev server with your Unity WebGL client:

1. **For file downloads** (in Unity's Server Configuration):
   - Set `FileDownloadServerUrl` to `http://localhost:8080`
   - Set `FileDownloadServerPort` to `8080`
   - Set `resourcePathForFilesToDownload` to `/game-files/`

2. **For WebSocket networking** (when implemented in `NetClient.cs`):
   ```csharp
   #if UNITY_WEBGL && !UNITY_EDITOR
       string wsUrl = "ws://localhost:8080/ws";
       // Connect using WebSocket library
   #else
       // Use TCP Socket for desktop/mobile
   #endif
   ```

## Troubleshooting

### Server won't start
- **Check port availability**: Make sure port 8080 is not in use by another application
  ```bash
  lsof -i :8080  # macOS/Linux
  netstat -ano | findstr :8080  # Windows
  ```
- **Check Node.js version**: Requires Node.js 14+ (18+ recommended for --watch mode)
  ```bash
  node --version
  ```

### Unity build not loading
- **Verify build path**: Check that `UNITY_BUILD_PATH` points to the correct directory
- **Check browser console**: Look for 404 errors or loading issues
- **Try accessing directly**: `http://localhost:8080/index.html`

### Game files not downloading
- **Verify file path**: Check that `GAME_FILES_PATH` contains the `.mul`, `.uop`, `.idx` files
- **Check file permissions**: Ensure the server has read access to the game files directory
- **Test direct access**: Try `http://localhost:8080/game-files/anim.mul` in your browser

### WebSocket connection fails
- **Check UO server**: Verify the UO server is reachable at `UO_HOST:UO_PORT`
- **Test with telnet**: `telnet 101.43.75.68 2593`
- **Check firewall**: Ensure outgoing TCP connections are allowed
- **Check browser console**: Look for WebSocket connection errors

### CORS errors
If you see CORS errors despite same-origin setup:
- **Verify URL**: Ensure Unity client is loaded from `http://localhost:8080` (not `file://` or different port)
- **Check browser security**: Some browsers block WebSocket on `localhost` - try `127.0.0.1` instead
- **Clear cache**: Browser cache might cause issues; try incognito mode

### Connection drops or timeouts
- **Check network**: Ensure stable connection to UO server
- **Increase timeout**: Modify `timeout: 10000` in `server.js` if needed
- **Check logs**: Server logs show detailed connection events

## Logs

The server provides detailed logging:
- `[HTTP]` - HTTP requests and responses
- `[WS]` - WebSocket connection events
- `[TCP]` - TCP connection to UO server
- `[SERVER]` - Server lifecycle events
- `[ERROR]` - Errors and exceptions

Example log output:
```
[2025-01-01T12:00:00.000Z] [SERVER] 🚀 Combined Dev Server started
[2025-01-01T12:00:05.123Z] [HTTP] GET / 200 45ms
[2025-01-01T12:00:10.456Z] [WS] [1] New WebSocket connection from ::1
[2025-01-01T12:00:10.789Z] [TCP] [1] Connected to UO server 101.43.75.68:2593
```

## Production Deployment

This server is intended for **local development only**. For production:

1. Use a reverse proxy (nginx/Caddy/Apache) for:
   - TLS/SSL termination (wss://)
   - Static file serving with caching
   - Load balancing
   - Rate limiting

2. Use a dedicated WebSocket proxy service

3. Configure proper security headers

4. Enable monitoring and logging

See `documents/webgl-wss-proxy.md` for production deployment guide.

## License

MIT

