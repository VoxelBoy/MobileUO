## WebGL OOM (Out-of-Memory) Issue — Detail & Remedies (Patch web-fix-005)

### What Happened
- During asset loading, WebGL hits an OOM: `_emscripten_resize_heap` fails, followed by `RuntimeError: memory access out of bounds`.
- The crash occurs after the Multi loader starts reading `MultiCollection.uop` and other large assets.
- WebGL heap is limited (browser-imposed, typically <= 2 GB; Unity initial/maximum defaults are lower).

### Why It Happens
- WebGL path in `UOFile` uses:
  ```csharp
  byte[] fileBytes = File.ReadAllBytes(FilePath);
  _handle = GCHandle.Alloc(fileBytes, GCHandleType.Pinned);
  ```
  This loads every asset file into WASM heap and pins it, preventing GC movement.
- With ~150 files (uop/mul) this consumes hundreds of MB+ and exhausts the WebAssembly heap.
- Desktop mmap path is cheap (paged from disk); WebGL has no mmap, so heap balloons.

### Immediate Mitigations
- Increase WebGL memory in Player Settings:
  - Initial Memory: 512–1024 MB
  - Maximum Memory: up to 2048 MB (if supported in Unity 6)
  - Enable Memory Growth
- Rebuild and retest; confirm log includes `[WebPatch] Version=web-fix-005`.

### Medium-Term Fix (Recommended)
- On-demand load/pin:
  - Do not pin all files at startup.
  - Load and pin only when `ReadArray`/`ReadStruct` is called; unpin after use, or keep a small LRU cache.
  - Keep file metadata (size, offsets) in memory; keep bytes out of heap until needed.

### Long-Term Optimization
- Stream large assets where possible; avoid whole-file buffering.
- Profile peak heap during load to size Initial/Max Memory appropriately.

### Action Plan
- Step 1: Bump Initial/Max Memory, rebuild, verify stability.
- Step 2: Implement on-demand load/pin with unpin or small cache.
- Step 3: Re-profile; adjust memory limits down if safe.

