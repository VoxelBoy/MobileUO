# WebSocket Implementation for WebGL

## Overview

Implemented WebSocket support for Unity WebGL builds to replace unsupported TCP Socket connections. The implementation uses JavaScript interop (jslib) to bridge C# code with browser WebSocket API, with a Node.js proxy server that tunnels WebSocket connections to TCP game servers.

## Problem Statement

- Unity WebGL cannot use `System.Net.Sockets.Socket` - it throws `SocketException: Success`
- Browsers only allow WebSocket connections, not raw TCP sockets
- Need to proxy TCP game server connection through WebSocket
- WebGL has no real threading support - blocking calls break the browser
- WebSocket connections are async - packets sent immediately after `Connect()` may be lost

## Solution Architecture

### Components

1. **JavaScript Bridge** (`WebSocketBridge.jslib`): JavaScript functions to create/manage WebSocket connections
2. **C# Wrapper** (`WebSocketWrapper.cs`): C# class that mimics Socket interface for WebGL
3. **NetClient Modification**: Updated `NetClient.cs` to use WebSocket on WebGL instead of Socket
4. **Send Queue**: Buffers packets sent during async connection establishment
5. **Proxy Server** (`web/dev-server/server.js`): Node.js server that tunnels WebSocket ↔ TCP

## Files Created/Modified

### New Files

1. **`Assets/Plugins/WebGL/WebSocketBridge.jslib`**
   - JavaScript functions for WebSocket operations
   - Functions: Create, GetState, Send, Receive, Close
   - Message queue for async message handling

2. **`Assets/Scripts/WebGL/WebSocketWrapper.cs`**
   - C# wrapper class that mimics Socket interface
   - Handles WebSocket connection, send, receive
   - Polls for messages (WebSocket is event-driven, but we poll in Update())

### Modified Files

1. **`Assets/Scripts/ClassicUO/src/Network/NetClient.cs`**
   - Added `#if UNITY_WEBGL && !UNITY_EDITOR` conditional compilation
   - Uses `WebSocketWrapper` instead of `Socket` on WebGL
   - Modified `Connect()`, `Send()`, `StartRecv()`, `Disconnect()`
   - Added async connection state management
   - Added send queue for packets sent during connection
   - Added `IsConnecting` property for connection state tracking

2. **`Assets/Scripts/ClassicUO/src/GameController.cs`**
   - Updated `OnNetworkUpdate()` to check `IsConnecting` state
   - Removed `Thread.Sleep(1)` for WebGL compatibility
   - Ensures game socket Update() is called while connecting

3. **`Assets/Scripts/ClassicUO/src/Utility/Exstentions.cs`**
   - Made `RaiseAsync()` methods WebGL-compatible (synchronous in WebGL)

4. **`Assets/Scripts/ClassicUO/src/Game/Scenes/LoginScene.cs`**
   - Added diagnostic logging to `HandleRelayServerPacket()`

5. **`web/dev-server/server.js`**
   - WebSocket to TCP proxy implementation
   - Extended idle timeout (2 minutes after connection)
   - Timeout reset on data activity

## How It Works

### Connection Flow

1. **Client calls `NetClient.Connect(ip, port)`**
   - On WebGL: Constructs WebSocket URL (e.g., `ws://localhost:8080/ws`)
   - Creates `WebSocketWrapper` instance
   - Calls JavaScript `MUO_WebSocket_Create()` to create browser WebSocket
   - Sets `_waitingForConnection = true` (connection is async)

2. **WebSocket connects to dev server**
   - Dev server accepts WebSocket on `/ws` endpoint
   - Server creates TCP connection to UO game server
   - Server logs connection: `[WS] [1] New WebSocket connection`

3. **Connection completion (in Update() loop)**
   - `Update()` polls `_webSocket.Connected` state
   - When connected: raises `Connected` event, starts receive, flushes send queue

4. **Data Flow**
   - **Client → Server**: C# calls `WebSocketWrapper.Send()` → JavaScript `MUO_WebSocket_Send()` → Browser WebSocket → Dev Server → TCP to UO server
   - **Server → Client**: UO server → TCP → Dev Server → WebSocket → JavaScript stores message → C# polls via `ProcessWebSocketRecv()` → NetClient processes

### UO Protocol Flow (Login → Game)

1. **Login Socket (Connection 1)**
   ```
   Connect → Login → Receive Server List → Select Server → Receive Relay Packet (0x8C) → Disconnect
   ```

2. **Game Socket (Connection 2) - Critical Flow**
   ```
   HandleRelayServerPacket() called:
   ├─> Disconnect LoginSocket
   ├─> Initialize encryption with seed
   ├─> Connect game socket (async)
   ├─> Enable compression
   ├─> Send 4-byte seed packet (may be queued if not connected yet)
   └─> Send PSecondLogin packet (may be queued if not connected yet)
   
   Update() loop:
   ├─> Detects connection complete
   ├─> Flushes queued packets (seed + PSecondLogin)
   └─> Packets sent to game server
   ```

### WebSocket URL Configuration

The WebSocket URL is determined in this order:
1. Environment variable `MUO_WS_URL` (if set)
2. Current page URL converted to WebSocket URL (same host/port, `ws://` or `wss://`)
3. Fallback: `ws://localhost:8080/ws`

Example: If Unity client loads from `http://localhost:8080/`, WebSocket URL becomes `ws://localhost:8080/ws`

## Key Implementation Details

### Async Connection Pattern

**Problem:** WebSocket connections are async in browsers. `Connect()` returns immediately, but connection completes later.

**Solution:** Non-blocking state polling in `Update()` loop:

```csharp
// In Connect():
_waitingForConnection = true;
_connectionStartTime = DateTime.Now;

// In Update():
if (_waitingForConnection)
{
    if (_webSocket.Connected)
    {
        _waitingForConnection = false;
        Connected.Raise();
        // Flush queued packets...
    }
    else if (timeout_exceeded)
    {
        Disconnect(SocketError.TimedOut);
    }
}
```

**Critical:** Never use `Thread.Sleep()` or `Task.Run()` in WebGL - they block the browser!

### Send Queue for Async Connections

**Problem:** `HandleRelayServerPacket()` calls `Connect()` then immediately calls `Send()`. In WebGL, connection is async, so `Send()` may be called before connection completes, causing packets to be dropped.

**Solution:** Send queue that buffers packets during connection:

```csharp
// In Send():
if (_webSocket.Connected)
{
    // Send immediately
    _webSocket.Send(data, 0, length, SocketFlags.None);
}
else if (_waitingForConnection)
{
    // Queue packet for later
    byte[] queuedData = new byte[length];
    Array.Copy(data, queuedData, length);
    _sendQueue.Enqueue((queuedData, length, skip_encryption));
}

// In Update() when connection completes:
while (_sendQueue.Count > 0)
{
    var (queuedData, queuedLength, _) = _sendQueue.Dequeue();
    _webSocket.Send(queuedData, 0, queuedLength, SocketFlags.None);
}
```

**Key Points:**
- Packets are **copied** to queue (not referenced) to avoid data corruption
- Queue is FIFO (preserves packet order - critical for UO protocol)
- Queue is flushed immediately when connection completes
- Queue is cleared on disconnect

### Connection State Management

**Problem:** `GameController.OnNetworkUpdate()` was checking `!Socket.IsConnected` and calling `LoginSocket.Update()` instead of `Socket.Update()` when game socket was connecting.

**Solution:** Added `IsConnecting` property:

```csharp
#if UNITY_WEBGL && !UNITY_EDITOR
public bool IsConnecting
{
    get { return _webSocket != null && _waitingForConnection; }
}
#endif
```

**Updated GameController:**
```csharp
else if (!NetClient.Socket.IsConnected && !NetClient.Socket.IsConnecting)
{
    // Only update login socket if game socket is idle
    NetClient.LoginSocket.Update();
}
else if (!NetClient.Socket.IsDisposed)
{
    // Update game socket if connected OR connecting
    NetClient.Socket.Update();
}
```

### Message Polling

WebSocket is event-driven (onmessage callback), but NetClient uses async BeginReceive pattern. Solution:
- JavaScript stores received messages in a queue (`Module["muoWebSocketMessages_" + id]`)
- C# polls for messages in `Update()` method via `ProcessWebSocketRecv()`
- Messages are dequeued and fed into existing `CircularBuffer` → `ExtractPackets()` flow

### Connection State

- JavaScript tracks state: 0=connecting, 1=open, 2=closing, 3=closed
- C# polls state in `Update()` to detect connection/disconnection
- `IsConnected` property checks WebSocket state on WebGL
- `IsConnecting` property tracks connection-in-progress state

### Error Handling

- WebSocket errors stored in `Module["muoWebSocketError_" + id]`
- C# retrieves error messages via `MUO_WebSocket_GetError()`
- Errors trigger `Disconnect()` with appropriate `SocketError` code

### TCP Timeout Management (Proxy Server)

**Problem:** TCP connections timed out after 10 seconds of idle time, causing disconnects while users were on server select screen.

**Solution:** Extended timeout with activity-based reset:

```javascript
// After connection succeeds:
upstream.setTimeout(120000); // 2 minutes idle timeout

// Reset on data activity:
ws.on('message', () => {
    upstream.setTimeout(120000); // Reset
});
upstream.on('data', () => {
    upstream.setTimeout(120000); // Reset
});
```

**Benefits:**
- Users can take time on server select screen
- Connection stays alive during normal gameplay pauses
- Still times out if truly idle (2 minutes)
- 10s timeout still applies to initial connection (fast failure)

## Critical Issues Resolved

### Issue 1: Thread.Sleep() Blocking Browser

**Problem:** `Thread.Sleep(1)` in `GameController.Update()` blocked browser main thread, causing page reloads.

**Fix:** Wrapped in `#if !UNITY_WEBGL` conditional - browser's `requestAnimationFrame` handles timing naturally.

**Location:** `Assets/Scripts/ClassicUO/src/GameController.cs`

### Issue 2: Task.Run() Not Working in WebGL

**Problem:** `RaiseAsync()` methods used `Task.Run()` which doesn't provide real threading in WebGL.

**Fix:** Made WebGL-compatible by running handlers synchronously in WebGL builds.

**Location:** `Assets/Scripts/ClassicUO/src/Utility/Exstentions.cs`

### Issue 3: Game Socket Update() Not Called During Connection

**Problem:** When game socket was connecting, `OnNetworkUpdate()` called `LoginSocket.Update()` instead of `Socket.Update()`.

**Fix:** Added `IsConnecting` property and updated `OnNetworkUpdate()` logic.

**Location:** `Assets/Scripts/ClassicUO/src/GameController.cs`, `Assets/Scripts/ClassicUO/src/Network/NetClient.cs`

### Issue 4: Packets Lost During Async Connection

**Problem:** `HandleRelayServerPacket()` called `Connect()` then immediately `Send()`, but connection was async, so packets were dropped.

**Fix:** Implemented send queue that buffers packets during connection and flushes when connection completes.

**Location:** `Assets/Scripts/ClassicUO/src/Network/NetClient.cs`

### Issue 5: TCP Idle Timeout Too Short

**Problem:** TCP connections timed out after 10 seconds, disconnecting users on server select screen.

**Fix:** Extended idle timeout to 2 minutes with activity-based reset.

**Location:** `web/dev-server/server.js`

## Testing

### Expected Behavior

1. **Server Logs** (when WebSocket connects):
   ```
   [WS] [1] New WebSocket connection from ::1
   [TCP] [1] Connected to UO server 127.0.0.1:2593
   ```

2. **Client Logs** (Unity console):
   ```
   [WebSocket] Connecting to ws://localhost:8080/ws
   [WebSocket] Creating connection 1 to ws://localhost:8080/ws
   [WebSocket] Connection 1 opened
   [WebSocket] Connection established successfully
   ```

3. **Login Flow:**
   ```
   Login → Server List → Select Server → [Relay] HandleRelayServerPacket called
   [Relay] Connecting game socket → [WebSocket] Queued packet (4 bytes)
   [WebSocket] Connection 2 opened → [WebSocket] Sending queued packet (4 bytes)
   [WebSocket] Sent 4 bytes successfully → Character List Received
   ```

4. **No SocketException**: The `SocketException: Success` error should be gone
5. **No page reloads**: Browser should not reload due to blocking calls
6. **No timeouts**: Connection should stay alive during server selection

### Troubleshooting

**No WebSocket connection logs:**
- Check browser console for WebSocket errors
- Verify dev server is running on port 8080
- Check that WebSocket path `/ws` is accessible
- Verify CORS (shouldn't be an issue with same-origin setup)

**WebSocket connects but no data:**
- Check server logs for TCP connection to UO server
- Verify UO server is reachable: `telnet 127.0.0.1 2593`
- Check browser console for WebSocket message errors
- Verify `ProcessWebSocketRecv()` is being called in `Update()`
- Check if packets are being queued (look for "[WebSocket] Queued packet" messages)

**Connection times out on server select:**
- Check server logs for timeout messages
- Verify timeout is set to 120000ms (2 minutes) after connection
- Check if timeout is being reset on data activity

**Game socket sends 0 bytes:**
- Check for "[Relay] HandleRelayServerPacket called" message
- Check for "[WebSocket] Send called" messages
- Verify connection state when Send() is called
- Check if packets are queued but not flushed

**Still getting SocketException:**
- Verify Unity build is WebGL (not desktop)
- Check that `#if UNITY_WEBGL && !UNITY_EDITOR` conditions are correct
- Rebuild Unity project after changes
- Clear browser cache (hard refresh: Cmd+Shift+R)

**Page reloads or browser freezes:**
- Check for `Thread.Sleep()` calls in WebGL code
- Check for `Task.Run()` blocking operations
- Verify all async operations use Update() polling pattern

## Configuration

### Environment Variable (Optional)

Set `MUO_WS_URL` environment variable to override WebSocket URL:
```bash
export MUO_WS_URL="ws://myserver.com:9000/ws"
```

### Dev Server Configuration

The dev server WebSocket endpoint is at `/ws` by default. To change:
1. Modify `server.js` WebSocketServer path
2. Update WebSocket URL construction in `NetClient.cs`

### Timeout Configuration

To adjust timeout values in `server.js`:

```javascript
// Initial connection timeout (handshake only)
timeout: 10000 // 10 seconds - can be reduced for faster failure detection

// Idle timeout after connection
upstream.setTimeout(120000); // 120 seconds (2 minutes)
// Increase for longer idle support (e.g., 300000 = 5 minutes)
// Decrease for more aggressive timeout (e.g., 60000 = 1 minute)
```

## WebGL Constraints & Best Practices

### What Doesn't Work in WebGL

❌ **`Thread.Sleep()`** - Blocks browser, causes crashes/reloads  
❌ **`Task.Run()`** - No real threading support  
❌ **`Thread.Start()`** - Not supported  
❌ **Blocking calls** - Will freeze browser  
❌ **Synchronous connection** - WebSocket is always async  

### What Works in WebGL

✅ **`Update()` / `FixedUpdate()`** - Called every frame  
✅ **Coroutines** - Non-blocking async operations  
✅ **`async/await`** - With proper WebGL support  
✅ **JavaScript interop callbacks** - Event-driven patterns  
✅ **Polling in Update loop** - Our solution for async operations  
✅ **Send queues** - Buffer packets during async operations  

### Best Practices

1. **Never assume connection is synchronous:**
   ```csharp
   // ❌ BAD - assumes immediate connection
   socket.Connect(ip, port);
   socket.Send(data);
   
   // ✅ GOOD - use state checking or queue
   socket.Connect(ip, port);
   if (socket.IsConnected)
       socket.Send(data);
   else if (socket.IsConnecting)
       // Queue packet (handled by send queue)
   ```

2. **Always check connection state before sending:**
   ```csharp
   if (socket.IsConnected)
   {
       socket.Send(data);
   }
   else if (socket.IsConnecting)
   {
       // Queue or wait for connection
   }
   ```

3. **Use Update() loops for async operations:**
   ```csharp
   // ✅ GOOD - non-blocking polling
   void Update()
   {
       if (_waitingForConnection && _webSocket.Connected)
       {
           // Connection completed
       }
   }
   ```

4. **Test both sockets in WebGL:**
   - Login socket (async, UI delay often masks issues)
   - Game socket (immediate sends, catches bugs)

## Production Deployment

### Dev vs Production

**Development:**
- Combined dev server (serves Unity build + WebSocket on same port)
- `ws://localhost:8080/ws`
- No CORS issues (same origin)

**Production:**
- Standalone proxy behind reverse proxy (nginx/ALB/Cloudflare)
- `wss://yourdomain.com/ws` (secure WebSocket)
- Configure CORS/WS upgrade in reverse proxy
- Use environment variables for configuration

### Checklist

- [ ] Use `wss://` (secure WebSocket) in production
- [ ] Configure reverse proxy for TLS termination
- [ ] Set `MUO_WS_URL` environment variable or hardcode production URL
- [ ] Configure timeout values for production (5-10 minutes recommended)
- [ ] Implement WebSocket ping/pong for keepalive (optional)
- [ ] Set up health checks (`/healthz` endpoint)
- [ ] Monitor connection metrics (bytes sent/received, timeouts)

## Known Limitations

- **Polling-based receive**: WebSocket messages are polled in `Update()`, not truly async
- **Two connections**: LoginSocket and Socket are separate (correct UO protocol)
- **No automatic reconnection**: Connection drops require manual reconnection
- **Message queue size**: No limit on message queue (could grow if C# doesn't poll fast enough)
- **Send queue size**: No limit on send queue (typically 1-3 packets, < 1KB)

## Future Improvements

- Add automatic reconnection logic
- Add message queue size limit
- Add send queue size limit
- Implement WebSocket ping/pong for keepalive
- Optimize message polling (currently polls every frame)
- Add connection retry with exponential backoff
- Add connection health monitoring
- Implement graceful degradation for connection failures

## Related Documents

- `tcp-timeout-fix.md` - TCP idle timeout fix details
- `game-socket-diagnostic.md` - Game socket connection diagnostics
- `webgl-wss-proxy.md` - WSS proxy design and architecture
- `diagnostic-steps.md` - Troubleshooting guide

## Summary

The WebSocket implementation successfully replaces TCP sockets in Unity WebGL builds by:
1. Using JavaScript interop to bridge C# with browser WebSocket API
2. Implementing async connection pattern with state polling
3. Adding send queue to handle packets sent during connection establishment
4. Proper connection state management for both login and game sockets
5. Proxy server with extended timeouts and activity-based reset

**Key Achievement:** Full UO client functionality in WebGL, including login, server selection, and game entry, with proper handling of async WebSocket connections and UO protocol requirements.
