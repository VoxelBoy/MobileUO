# Game Socket Connection Diagnostic

## Date: December 18, 2025

## Issue Summary

**Problem:** Connection 2 (game socket) connects but sends 0 bytes, causing UO server to close connection after ~80 seconds.

**Expected:** Connection 2 should immediately send seed + PSecondLogin packets after connecting.

## UO Protocol Overview

### Correct Flow

```
1. User starts game
   └─> Connection 1 (Login Socket) connects to login server

2. User enters credentials
   └─> Connection 1 sends login packet

3. Server responds with server list (0xA8 packet)
   └─> Client displays server selection UI

4. User selects server
   └─> Connection 1 sends server selection packet (PSelectServer)

5. Server responds with relay packet (0x8C)
   ├─> Contains: game server IP, port, seed
   └─> Client receives this packet

6. Client processes relay packet (HandleRelayServerPacket):
   ├─> Disconnect Connection 1 (login socket)
   ├─> Initialize encryption with seed
   ├─> Connect Connection 2 (game socket) to game server IP:port
   ├─> Enable compression
   ├─> Send 4-byte seed packet ⚠️ IMMEDIATELY
   └─> Send PSecondLogin packet ⚠️ IMMEDIATELY

7. Game server receives packets:
   ├─> Validates seed
   └─> Sends character list (0xA9 packet)

8. Client displays character selection
```

### What's Happening

```
✅ 1-5: Working correctly (Connection 1: 86 bytes sent, 227 bytes received)
❓ 6: HandleRelayServerPacket called?
❌ 6: Seed and PSecondLogin packets NOT being sent
❌ 7: Game server receives nothing
⏱️ Game server waits ~80 seconds for seed packet
❌ Game server times out and closes connection
```

## Diagnostic Logging Added

### To `LoginScene.cs` - `HandleRelayServerPacket()`

Added comprehensive tracing:
```csharp
Log.Trace("[Relay] HandleRelayServerPacket called");
Log.Trace($"[Relay] Server: {ipStr}:{port}, Seed: {seed}");
Log.Trace("[Relay] Disconnecting login socket");
Log.Trace($"[Relay] Initializing encryption with seed {seed}");
Log.Trace($"[Relay] Connecting game socket to {ipStr}:{port}");
Log.Trace("[Relay] Enabling compression");
Log.Trace($"[Relay] Sending seed packet (4 bytes): {BitConverter.ToString(ss)}");
Log.Trace("[Relay] Sending PSecondLogin packet");
Log.Trace("[Relay] HandleRelayServerPacket complete");
```

### To `NetClient.cs` - `Send()`

Already added in previous iteration:
```csharp
Log.Trace($"[WebSocket] Send called: length={length}, isConnected={isConnected}, isConnecting={isConnecting}");
Log.Trace($"[WebSocket] Queued packet ({length} bytes) - connection pending");
Log.Trace($"[WebSocket] Sending immediately ({length} bytes)");
Log.Trace($"[WebSocket] Sent {sent} bytes successfully");
```

## Expected Log Output

### If Working Correctly

**When user selects server:**
```
11:37:02 |  Trace   | [Relay] HandleRelayServerPacket called
11:37:02 |  Trace   | [Relay] Server: 127.0.0.1:2593, Seed: 123456789
11:37:02 |  Trace   | [Relay] Disconnecting login socket
11:37:02 |  Trace   | Disconnected [login socket]
11:37:02 |  Trace   | [Relay] Initializing encryption with seed 123456789
11:37:02 |  Trace   | [Relay] Connecting game socket to 127.0.0.1:2593
[WebSocket] Creating connection 2 to ws://localhost:8080/ws
11:37:02 |  Trace   | [Relay] Enabling compression
11:37:02 |  Trace   | [Relay] Sending seed packet (4 bytes): 07-5B-CD-15
[WebSocket] Send called: length=4, isConnected=false, isConnecting=true, socket=exists
[WebSocket] Queued packet (4 bytes) - connection pending (queue size: 1)
11:37:02 |  Trace   | [Relay] Sending PSecondLogin packet
[WebSocket] Send called: length=62, isConnected=false, isConnecting=true, socket=exists
[WebSocket] Queued packet (62 bytes) - connection pending (queue size: 2)
11:37:02 |  Trace   | [Relay] HandleRelayServerPacket complete
[WebSocket] Connected: 2
[WebSocket] Connection 2 opened
11:37:02 |  Trace   | [WebSocket] Connection established successfully
[WebSocket] Sending queued packet (4 bytes)
[WebSocket] Sent 4 bytes successfully
[WebSocket] Sending queued packet (62 bytes)
[WebSocket] Sent 62 bytes successfully
```

### Possible Failure Scenarios

#### Scenario A: HandleRelayServerPacket Never Called

**Symptoms:**
- No "[Relay]" messages in log
- Connection 2 connects but idle

**Possible Causes:**
- 0x8C relay packet not received from server
- Packet handler not registered
- Packet ID mismatch

**Investigation:**
- Check if 0x8C packet is in server list response
- Check NetClient_PacketReceived registration
- Add logging to packet switch statement

#### Scenario B: HandleRelayServerPacket Called, Send() Not Called

**Symptoms:**
```
[Relay] HandleRelayServerPacket called
[Relay] Sending seed packet...
[Relay] Sending PSecondLogin packet
[Relay] HandleRelayServerPacket complete
(no "[WebSocket] Send called" messages)
```

**Possible Causes:**
- Send() method signature changed
- Plugin filtering packets (ProcessSendPacket returns false)
- Exception thrown before reaching Send()

**Investigation:**
- Check Plugin.ProcessSendPacket() implementation
- Add try-catch around sends
- Check if Send() overloads match

#### Scenario C: Send() Called But Packets Not Queued/Sent

**Symptoms:**
```
[WebSocket] Send called: length=4, isConnected=false, isConnecting=false, socket=null
[WebSocket] Cannot send - socket not ready
```

**Possible Causes:**
- Socket already disposed
- Connection state incorrect
- IsConnecting not set properly

**Investigation:**
- Check Connect() implementation
- Verify _waitingForConnection is set
- Check IsConnecting property

## Next Steps

### 1. Rebuild Unity WebGL Client

**Critical:** The new logging MUST be in the build.

```bash
# In Unity Editor
File → Build Settings → WebGL → Build
```

### 2. Clear Browser Cache

**Critical:** Old WASM may be cached!

- Hard refresh: `Cmd+Shift+R` (Mac) or `Ctrl+Shift+R` (Windows)
- Or: DevTools → Application → Clear storage → Clear site data

### 3. Test and Collect Full Logs

1. Start dev server (already running)
2. Open `http://localhost:8080/`
3. Open DevTools Console (F12)
4. **Clear console**
5. Login
6. Select server
7. **Copy ENTIRE console output**
8. **Copy server log output**

### 4. Analyze Logs

Look for:
- ✅ "[Relay] HandleRelayServerPacket called" - Is it being called?
- ✅ "[Relay] Sending seed packet" - Does it reach the send?
- ✅ "[WebSocket] Send called" - Is Send() being invoked?
- ✅ "[WebSocket] Queued packet" - Are packets queued?
- ✅ "[WebSocket] Sent X bytes" - Are packets actually sent?

## Questions to Answer

### 1. Should it use multiple connections?

**YES.** This is the standard UO protocol:
- **Connection 1 (Login Socket):** Login server authentication
- **Connection 2 (Game Socket):** Game server connection

This is correct behavior. The issue is not with having multiple connections, but with Connection 2 not sending packets.

### 2. How to ensure new connection receives packets?

**The send queue implementation handles this:**
- Packets sent during connection → queued
- Connection completes → queue flushed
- Packets sent after connection → immediate

**But the queue only works if:**
1. `Send()` is actually called
2. Connection state is tracked correctly
3. Update() loop processes the queue

## Root Cause Hypotheses

### Hypothesis 1: Unity Build Doesn't Include Changes

**Likelihood:** HIGH

**Evidence:**
- No diagnostic logging appearing in console
- Code changes were made but no rebuild confirmed

**Solution:**
- Rebuild Unity project
- Verify build timestamp
- Hard refresh browser

### Hypothesis 2: HandleRelayServerPacket Not Called

**Likelihood:** MEDIUM

**Evidence:**
- No [Relay] messages would appear

**Solution:**
- Check packet handler registration
- Verify 0x8C packet received
- Check packet switch statement

### Hypothesis 3: Plugin Filtering Packets

**Likelihood:** LOW

**Evidence:**
- Plugin.ProcessSendPacket() might return false

**Solution:**
- Check plugin implementation
- Add logging to ProcessSendPacket
- Bypass plugin for testing

### Hypothesis 4: Exception in HandleRelayServerPacket

**Likelihood:** MEDIUM

**Evidence:**
- If exception thrown, sends never happen
- But no error messages visible

**Solution:**
- Add try-catch with logging
- Check Unity error logs
- Check browser console for errors

## Action Required

**Please rebuild the Unity WebGL client** with the new logging and test again. The diagnostic logs will tell us exactly where the issue is:

1. If NO [Relay] messages → HandleRelayServerPacket not called
2. If [Relay] but NO [WebSocket] Send → Send() not being called
3. If [WebSocket] Send but "socket not ready" → Connection state issue
4. If [WebSocket] Queued but not sent → Queue flush issue

**After rebuilding, share the FULL console output from login → server selection → server entry.**
