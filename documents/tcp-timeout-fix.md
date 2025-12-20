# TCP Idle Timeout Fix

## Date: December 18, 2025

## Problem: Connection Times Out on Server Select Page

### Symptoms
- Login works perfectly ✅ (83 bytes sent, 216 bytes received)
- Server list displays ✅
- User waits on server select page
- **After 10 seconds: Connection times out** ❌
- Error: "upstream timeout code: 1011"

### Logs
**Client:**
```
11:18:57 |  Trace   | Start login to: 127.0.0.1,2593
[WebSocket] Connection 1 opened
11:18:57 |  Info    | Connected!
11:18:57 |  Trace   | [WebSocket] Connection established successfully
[After ~10 seconds]
[WebSocket] Closed 1: upstream timeout code: 1011
```

**Server:**
```
[00:18:57.561Z] [WS] [1] New WebSocket connection from ::1
[00:18:57.563Z] [TCP] [1] Connected to UO server 127.0.0.1:2593
[00:19:07.568Z] [TCP] [1] TCP connection timeout
[00:19:07.569Z] [WS] [1] Connection closed: upstream timeout (sent: 83 bytes, received: 216 bytes)
```

## Root Cause

The TCP socket in `server.js` had a **10-second idle timeout**:

```javascript
const upstream = net.createConnection({
  host: UO_HOST,
  port: UO_PORT,
  timeout: 10000 // 10 second timeout
});
```

### The Issue

1. Login succeeds → server list sent
2. User looks at server list (takes time to decide)
3. No packets exchanged for > 10 seconds
4. TCP socket times out
5. Connection closes

**Why this is a problem:**
- UO servers don't send keepalive packets frequently
- Client doesn't send keepalive while on UI screens
- Users may pause to read server list, check ping, etc.
- 10 seconds is too short for human interaction time

## Solution

### 1. Longer Initial Timeout
Changed initial connection timeout from 10s to remain at 10s (for connection handshake only).

### 2. Extended Idle Timeout After Connection
After successful connection, increase timeout to 2 minutes:

```javascript
const upstream = net.createConnection({
  host: UO_HOST,
  port: UO_PORT,
  timeout: 10000 // 10 second connection timeout (only for initial handshake)
}, () => {
  log('TCP', `[${connId}] Connected to UO server ${UO_HOST}:${UO_PORT}`);
  // After connection, set a longer idle timeout (2 minutes)
  upstream.setTimeout(120000); // 120 seconds = 2 minutes idle timeout
});
```

### 3. Reset Timeout on Activity
Reset the 2-minute timeout whenever data flows:

```javascript
// On data from client
ws.on('message', (data) => {
  upstream.setTimeout(120000); // Reset to 2 minutes
  upstream.write(data);
});

// On data from server
upstream.on('data', (chunk) => {
  upstream.setTimeout(120000); // Reset to 2 minutes
  ws.send(chunk);
});
```

## How It Works

```
1. WebSocket connects → TCP connects with 10s timeout
2. TCP connects successfully → timeout extended to 120s
3. Login packets exchanged → timeout resets to 120s
4. Server list received → timeout resets to 120s
5. User sits on server select page for 30s → no timeout (< 120s)
6. User selects server → new packets → timeout resets to 120s
7. Connection stays alive as long as data flows every 2 minutes
```

## Benefits

- ✅ Users can take their time on server select screen
- ✅ Connection stays alive during normal gameplay pauses
- ✅ Still times out if truly idle (2 minutes)
- ✅ Timeout resets on any activity (keeps active connections alive)
- ✅ 10s timeout still applies to initial connection (catches dead servers quickly)

## Files Modified

### `web/dev-server/server.js`

**Modified:**
- Connection establishment: Set 2-minute timeout after successful connection
- `ws.on('message')`: Reset timeout on client → server data
- `upstream.on('data')`: Reset timeout on server → client data

## Testing

### Expected Behavior

1. **Login:**
   - Connect → 10s timeout active
   - Handshake completes → 120s timeout active
   - Login packets → timeout resets
   - ✅ Login succeeds

2. **Server Selection:**
   - Server list received → timeout resets
   - User waits 30 seconds → no timeout
   - User waits 60 seconds → no timeout
   - User waits 90 seconds → no timeout
   - ✅ Connection stays alive

3. **Server Entry:**
   - User selects server → packet sent → timeout resets
   - Game socket connects
   - ✅ Can enter game

4. **True Idle:**
   - User goes AFK for 3+ minutes → timeout
   - ✅ Connection closes (as expected)

### Test Cases

- [ ] Login → wait 30s on server select → select server → ✅ works
- [ ] Login → wait 60s on server select → select server → ✅ works
- [ ] Login → wait 90s on server select → select server → ✅ works
- [ ] Login → wait 150s on server select → ❌ timeout (expected)

## Configuration

To adjust timeout values, edit `server.js`:

```javascript
// Initial connection timeout (handshake only)
timeout: 10000 // 10 seconds - can be reduced for faster failure detection

// Idle timeout after connection
upstream.setTimeout(120000); // 120 seconds (2 minutes)
// Increase for longer idle support (e.g., 300000 = 5 minutes)
// Decrease for more aggressive timeout (e.g., 60000 = 1 minute)
```

## Comparison with Production

**Classic UO Servers:**
- Typically have **much longer** timeouts (5-10 minutes)
- May implement application-level keepalive (ping packets)
- Some servers never timeout (only on disconnect packet)

**Our Proxy:**
- 2 minutes is reasonable for development
- For production, consider:
  - Increasing to 5-10 minutes
  - Implementing WebSocket ping/pong
  - Adding application-level keepalive if server supports it

## Related Issues Fixed

This fix also resolves:
- Timeout while creating character
- Timeout while reading character stats
- Timeout during any UI interaction that takes time
- Spurious disconnects during slow connections

## Prevention

For future proxy development:

1. **Always use different timeouts for:**
   - Connection handshake (short: 5-10s)
   - Idle after connection (long: 2-10 minutes)

2. **Always reset timeout on activity:**
   - On data from client
   - On data from server

3. **Consider application-level keepalive:**
   - WebSocket ping/pong
   - UO protocol keepalive packets
   - Heartbeat mechanism

## Related Documents

- `webgl-websocket-fix.md` - Initial Thread.Sleep() fix
- `webgl-blocking-fixes.md` - GameController Update() fix
- `webgl-async-connection-fix.md` - Send queue implementation
- `websocket-implementation.md` - WebSocket implementation details
- `webgl-wss-proxy.md` - WSS proxy design

## Summary

The connection was timing out after 10 seconds of idle time while users were on the server select screen. Fixed by:
1. Keeping 10s timeout for initial connection (fast failure)
2. Extending to 120s (2 minutes) after connection established
3. Resetting timeout on any data activity

**Expected result:** Users can now take their time on server select screen without being disconnected. Connection stays alive during normal gameplay pauses.
