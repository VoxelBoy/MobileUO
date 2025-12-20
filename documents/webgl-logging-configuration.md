# WebGL Logging Configuration Guide

## Overview

This guide explains how logging works in WebGL builds and how to check/configure Trace log visibility.

## How Logging Works in WebGL

### Log System Architecture

1. **ClassicUO Log System** (`Log.Trace()`, `Log.Info()`, etc.)
   - Uses `Console.WriteLine()` internally
   - Logs are filtered by `LogTypes` flags
   - Output goes to `System.Console`

2. **ConsoleRedirect** (`Assets/Scripts/ConsoleRedirect.cs`)
   - Redirects `System.Console.WriteLine()` → `UnityEngine.Debug.Log()`
   - Called in `Init.cs` during `Awake()` (early in game lifecycle)
   - Ensures ClassicUO logs appear in browser console

3. **UnityEngine.Debug.Log()**
   - Always visible in browser console
   - Not affected by LogTypes filtering
   - Direct output to browser DevTools

### Log Initialization

**Location:** `Assets/Scripts/ClientRunner.cs` line 352

```csharp
Log.Start(LogTypes.All);  // Enables ALL log types including Trace
```

**LogTypes Enum:**
```csharp
enum LogTypes : byte
{
    None = 0x00,
    Info = 0x01,
    Debug = 0x02,
    Trace = 0x04,      // ← Trace logs
    Warning = 0x08,
    Error = 0x10,
    Panic = 0x20,
    All = byte.MaxValue  // Includes Trace
}
```

## Checking if Trace Logs are Enabled

### Method 1: Check Log Initialization

**File:** `Assets/Scripts/ClientRunner.cs`

Look for:
```csharp
Log.Start(LogTypes.All);  // ✅ Trace enabled
```

If you see:
```csharp
Log.Start(LogTypes.Info | LogTypes.Warning | LogTypes.Error);  // ❌ Trace NOT enabled
```

### Method 2: Check at Runtime

Add this to any script that runs early (e.g., `Init.cs` or `ClientRunner.cs`):

```csharp
// After Log.Start()
Log.Trace("TEST: Trace logs are enabled");
Log.Info("TEST: Info logs are enabled");
UnityEngine.Debug.Log("TEST: Debug.Log always works");
```

**Expected output in browser console:**
```
TEST: Debug.Log always works  ← Always shows
11:30:45 AM |  Info    | TEST: Info logs are enabled  ← Shows if Info enabled
11:30:45 AM |  Trace   | TEST: Trace logs are enabled  ← Shows if Trace enabled
```

### Method 3: Check ConsoleRedirect

**File:** `Assets/Scripts/Init.cs` line 31

Verify:
```csharp
ConsoleRedirect.Redirect();  // Must be called for Console.WriteLine to work in WebGL
```

**If missing:** ClassicUO logs won't appear in browser console (they'll be lost).

## Current Configuration

### ✅ Trace Logs ARE Enabled

**Evidence:**
- `Log.Start(LogTypes.All)` is called in `ClientRunner.cs`
- `LogTypes.All` includes `Trace` (0x04)
- `ConsoleRedirect.Redirect()` is called in `Init.cs`
- `[Relay]` Trace logs ARE appearing (proving Trace works)

### Why Some Trace Logs Don't Appear

**The Issue:** Some `Log.Trace()` calls appear, others don't, even though Trace is enabled.

**Possible Causes:**

1. **Log Message Format**
   - Very long messages may be truncated by browser console
   - Long file paths in log messages may cause issues
   - **Solution:** Use shorter prefixes (e.g., `[LoginScene]` instead of full path)

2. **Browser Console Filtering**
   - Some browsers filter console output
   - Very verbose logs might be hidden
   - **Solution:** Use `Log.Info()` for important messages

3. **Timing Issues**
   - Logs written before `ConsoleRedirect.Redirect()` won't appear
   - Logs written during scene transitions might be lost
   - **Solution:** Use `UnityEngine.Debug.Log()` for critical logs

4. **Console Buffer Limits**
   - Browser console has message limits
   - Old messages might be dropped
   - **Solution:** Clear console before testing

## Configuration Options

### Option 1: Enable All Logs (Current - Recommended)

```csharp
// In ClientRunner.cs
Log.Start(LogTypes.All);  // ✅ All logs enabled including Trace
```

**Pros:**
- Maximum visibility
- All diagnostic information available
- Easy debugging

**Cons:**
- More verbose output
- Slightly more performance overhead

### Option 2: Enable Specific Log Types

```csharp
// In ClientRunner.cs
Log.Start(LogTypes.Info | LogTypes.Warning | LogTypes.Error | LogTypes.Trace);
```

**Pros:**
- Control which logs appear
- Less verbose if you disable Debug

**Cons:**
- Must remember to include Trace if you need it

### Option 3: Change Log Level at Runtime

```csharp
// Enable Trace later if needed
Log.Resume(LogTypes.Trace);

// Disable Trace for production
Log.Pause();  // Sets to LogTypes.None
Log.Resume(LogTypes.Info | LogTypes.Warning | LogTypes.Error);  // Re-enable specific types
```

## Best Practices for WebGL Logging

### 1. Use Appropriate Log Levels

```csharp
Log.Trace("Detailed diagnostic info");  // Verbose, may not always show
Log.Info("Important information");      // Always visible
Log.Warn("Warnings");                   // Always visible
Log.Error("Errors");                     // Always visible
```

### 2. Use Short, Consistent Prefixes

```csharp
// ❌ BAD - Too long, may be truncated
Log.Trace("[Assets/Scripts/ClassicUO/src/Game/Scenes/LoginScene.cs] Packet received");

// ✅ GOOD - Short and clear
Log.Trace("[LoginScene] Packet 0x8C received");
```

### 3. Use UnityEngine.Debug.Log for Critical Logs

```csharp
// Always visible, not affected by LogTypes
UnityEngine.Debug.Log("[Critical] Important message");
```

### 4. Check ConsoleRedirect is Called

Ensure `ConsoleRedirect.Redirect()` is called early:
- ✅ Called in `Init.cs` `Awake()` (current setup)
- ✅ Called before `Log.Start()`

## Troubleshooting

### Problem: No Trace Logs Appearing

**Check:**
1. Is `Log.Start(LogTypes.All)` called? → Check `ClientRunner.cs`
2. Is `ConsoleRedirect.Redirect()` called? → Check `Init.cs`
3. Are you looking in the right console? → Browser DevTools Console tab
4. Is console filtered? → Check browser console filter settings

**Solution:**
```csharp
// Add to Init.cs or ClientRunner.cs after Log.Start()
Log.Trace("TEST: Trace enabled");
UnityEngine.Debug.Log("TEST: Debug.Log works");
// Both should appear in browser console
```

### Problem: Some Trace Logs Show, Others Don't

**Check:**
1. Log message length (very long messages may be truncated)
2. Log message format (special characters, file paths)
3. Timing (logs written before ConsoleRedirect won't show)

**Solution:**
- Use shorter log messages
- Use `Log.Info()` for important messages
- Use `UnityEngine.Debug.Log()` for critical diagnostics

### Problem: Too Many Logs

**Solution:**
```csharp
// Disable Trace in production
Log.Resume(LogTypes.Info | LogTypes.Warning | LogTypes.Error);
```

## Verification Checklist

- [ ] `Log.Start(LogTypes.All)` is called in `ClientRunner.cs`
- [ ] `ConsoleRedirect.Redirect()` is called in `Init.cs`
- [ ] Test log appears: `Log.Trace("TEST")` shows in browser console
- [ ] `[Relay]` logs are visible (proves Trace works)
- [ ] Browser console is not filtered
- [ ] Console is cleared before testing

## Current Status

✅ **Trace logs ARE enabled** - `Log.Start(LogTypes.All)` includes Trace  
✅ **ConsoleRedirect is set up** - `ConsoleRedirect.Redirect()` called in `Init.cs`  
✅ **Trace logs work** - `[Relay]` logs prove Trace is functional  

**The issue with switch statement logs not appearing is likely:**
- Log message format (long path strings)
- Browser console filtering/truncation
- Not a configuration problem

**Solution:** Use shorter log prefixes (already applied in code).

## Related Files

- `Assets/Scripts/ClientRunner.cs` - Log initialization
- `Assets/Scripts/Init.cs` - ConsoleRedirect setup
- `Assets/Scripts/ConsoleRedirect.cs` - Console redirection implementation
- `external/ClassicUO/src/Utility/Logging/Log.cs` - Log API
- `external/ClassicUO/src/Utility/Logging/Logger.cs` - Log implementation
- `external/ClassicUO/src/Utility/Logging/LogTypes.cs` - Log type definitions
