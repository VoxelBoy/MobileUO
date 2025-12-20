# WebSocket Diagnostic Steps

## Current Status

The game socket connection is still timing out with 0 bytes sent. The send queue implementation appears correct, but no queue messages are appearing in the logs.

## Diagnostic Logging Added

Added detailed logging to `NetClient.cs` Send() method to diagnose:

1. **When Send() is called:**
   - Packet length
   - Connection state (connected/connecting/disconnected)
   - Socket existence

2. **Which path is taken:**
   - Immediate send (if connected)
   - Queue packet (if connecting)
   - Warning (if neither)

3. **Send results:**
   - Bytes actually sent
   - Success/failure status
   - Queue size after queuing

## Expected Log Output

### If Working Correctly (packets queued):
```
[WebSocket] Connecting to ws://localhost:8080/ws
[WebSocket] Creating connection 2
[WebSocket] Send called: length=4, isConnected=false, isConnecting=true, socket=exists
[WebSocket] Queued packet (4 bytes) - connection pending (queue size: 1)
[WebSocket] Send called: length=62, isConnected=false, isConnecting=true, socket=exists
[WebSocket] Queued packet (62 bytes) - connection pending (queue size: 2)
[WebSocket] Connected: 2
[WebSocket] Connection 2 opened
[WebSocket] Connection established successfully
[WebSocket] Sending queued packet (4 bytes)
[WebSocket] Sent 4 bytes successfully
[WebSocket] Sending queued packet (62 bytes)
[WebSocket] Sent 62 bytes successfully
```

### If Timing Issue (sends after connection):
```
[WebSocket] Connecting to ws://localhost:8080/ws
[WebSocket] Creating connection 2
[WebSocket] Connected: 2
[WebSocket] Connection 2 opened
[WebSocket] Connection established successfully
[WebSocket] Send called: length=4, isConnected=true, isConnecting=false, socket=exists
[WebSocket] Sending immediately (4 bytes)
[WebSocket] Sent 4 bytes successfully
[WebSocket] Send called: length=62, isConnected=true, isConnecting=false, socket=exists
[WebSocket] Sending immediately (62 bytes)
[WebSocket] Sent 62 bytes successfully
```

### If Send() Not Called:
```
[WebSocket] Connecting to ws://localhost:8080/ws
[WebSocket] Creating connection 2
[WebSocket] Connected: 2
[WebSocket] Connection 2 opened
[WebSocket] Connection established successfully
(no Send messages - packets never reach Send() method)
```

### If Socket Disposed Early:
```
[WebSocket] Connecting to ws://localhost:8080/ws
[WebSocket] Creating connection 2
[WebSocket] Send called but socket is disposed (length: 4)
```

## Next Steps

1. **Rebuild Unity WebGL Client:**
   ```bash
   # In Unity Editor
   File → Build Settings → WebGL → Build
   ```

2. **Clear Browser Cache:**
   - Important: Old WASM may be cached
   - Hard refresh: Cmd+Shift+R (Mac) or Ctrl+Shift+R (Windows)

3. **Test and Collect Logs:**
   - Start dev server: `cd web/dev-server && npm run dev`
   - Open browser: `http://localhost:8080/`
   - Open DevTools Console (F12)
   - Login → Select Server
   - **Save all console output**
   - **Save server log output**

4. **Analyze Results:**
   - Check which "Send called" messages appear
   - Check connection state when Send() is called
   - Check if packets are queued or sent immediately
   - Check if Send() is called at all

## Possible Scenarios

### Scenario A: Packets Not Reaching Send()

**Symptoms:** No "Send called" messages in logs

**Possible Causes:**
- Code path bypasses Send() method
- Different Send() overload being called
- Packets filtered before reaching Send()

**Investigation:**
- Check if HandleRelayServerPacket() is being called
- Add logging to HandleRelayServerPacket()
- Check Plugin.ProcessSendPacket() return value

### Scenario B: Send() Called Too Late

**Symptoms:** "isConnected=true, isConnecting=false" when Send() is called

**Possible Causes:**
- Connection completes in same frame as Connect()
- HandleRelayServerPacket() runs after OnNetworkUpdate()
- Update() order of operations issue

**Investigation:**
- Check GameController update order
- Add frame counter to logs
- Check if HandleRelayServerPacket is async

### Scenario C: Socket Disposed Before Send()

**Symptoms:** "socket is disposed" message

**Possible Causes:**
- LoginSocket disconnect triggers game socket disposal
- Error in connection cleanup
- Race condition in socket management

**Investigation:**
- Check Disconnect() call stack
- Check socket lifecycle
- Check IsDisposed flag management

### Scenario D: Send() Returns 0 Bytes

**Symptoms:** "Send called" but "send failed - returned 0"

**Possible Causes:**
- WebSocketWrapper.Send() implementation issue
- JavaScript bridge error
- Browser WebSocket API issue

**Investigation:**
- Check WebSocketWrapper.Send() implementation
- Check JavaScript MUO_WebSocket_Send()
- Check browser console for JS errors

## Checklist

- [ ] Rebuild Unity WebGL client with new logging
- [ ] Clear browser cache / hard refresh
- [ ] Test login → server selection → enter server
- [ ] Collect full console logs
- [ ] Collect full server logs
- [ ] Identify which scenario matches the logs
- [ ] Report findings with log snippets

## Debug Commands

If needed, you can add these to HandleRelayServerPacket() for more visibility:

```csharp
private void HandleRelayServerPacket(Packet p)
{
    p.Seek(0);
    p.MoveToData();

    byte[] ip = { p.ReadByte(), p.ReadByte(), p.ReadByte(), p.ReadByte() };
    ushort port = p.ReadUShort();
    uint seed = p.ReadUInt();
    
    Log.Trace($"[Relay] Disconnecting login socket...");
    NetClient.LoginSocket.Disconnect();
    
    Log.Trace($"[Relay] Initializing encryption with seed {seed}...");
    EncryptionHelper.Initialize(false, seed, (ENCRYPTION_TYPE)Settings.GlobalSettings.Encryption);

    Log.Trace($"[Relay] Connecting game socket to {string.Join(".", ip)}:{port}...");
    NetClient.Socket.Connect(new IPAddress(ip), port);
    
    Log.Trace($"[Relay] Enabling compression...");
    NetClient.Socket.EnableCompression();
    
    byte[] ss = new byte[4] { (byte)(seed >> 24), (byte)(seed >> 16), (byte)(seed >> 8), (byte)seed };
    
    Log.Trace($"[Relay] Sending seed packet (4 bytes)...");
    NetClient.Socket.Send(ss, 4, true, true);
    
    Log.Trace($"[Relay] Sending PSecondLogin packet...");
    NetClient.Socket.Send(new PSecondLogin(Account, Password, seed));
    
    Log.Trace($"[Relay] HandleRelayServerPacket complete");
}
```

This will show exactly where in the relay process each step happens.
