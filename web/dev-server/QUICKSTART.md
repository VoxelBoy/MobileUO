# Quick Start Guide

## 1. Install Dependencies

```bash
cd web/dev-server
npm install
```

## 2. Start the Server

```bash
npm start
```

You should see:
```
🚀 Combined Dev Server started
- HTTP Server: http://localhost:8080
- Unity Build: http://localhost:8080/
- Game Files: http://localhost:8080/game-files/
- WebSocket: ws://localhost:8080/ws
- Health Check: http://localhost:8080/healthz
- UO Server Proxy: 101.43.75.68:2593
```

## 3. Open Unity WebGL Client

Open your browser to:
```
http://localhost:8080/
```

## 4. Configure Unity Client (if needed)

In Unity's Server Configuration:
- **File Download Server URL**: `http://localhost:8080`
- **File Download Server Port**: `8080`
- **Resource Path**: `/game-files/`

## 5. Test File Downloads

Try accessing a game file directly:
```
http://localhost:8080/game-files/anim.mul
```

It should download the file.

## 6. Test Health Check

```bash
curl http://localhost:8080/healthz
```

Should return: `ok`

## Common Issues

### Port 8080 already in use
Change the port:
```bash
PORT=9000 npm start
```

### UO server not reachable
Change the UO server address:
```bash
UO_HOST=myserver.com UO_PORT=2593 npm start
```

### Unity build not loading
Check the paths in the server startup logs and verify they match your file structure.

## Next Steps

- See [README.md](README.md) for full documentation
- See [documents/webgl-wss-proxy.md](../../documents/webgl-wss-proxy.md) for production deployment

## Development Tips

### Auto-reload (Node.js 18+)
```bash
npm run dev
```

The server will automatically restart when you modify `server.js`.

### Custom Configuration
Create a `.env` file in this directory:
```env
PORT=9000
UO_HOST=myserver.com
UO_PORT=2593
```

Then start normally:
```bash
npm start
```

### Debugging
Watch the server logs for detailed information about:
- HTTP requests
- WebSocket connections
- TCP proxy activity
- Errors and issues

All logs are timestamped and categorized for easy troubleshooting.

