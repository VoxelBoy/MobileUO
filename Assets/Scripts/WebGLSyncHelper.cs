using System;
using System.Collections;
using System.Runtime.InteropServices;
using UnityEngine;

public static class WebGLSyncHelper
{
    // Increment this to verify latest build is loaded.
    public const string PatchVersion = "web-fix-005";
#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")]
    private static extern void MUO_BeginSyncFiles();

    // 0 = done, 1 = pending, 2 = error
    [DllImport("__Internal")]
    private static extern int MUO_GetSyncState();

    [DllImport("__Internal")]
    private static extern IntPtr MUO_GetSyncError();

    [DllImport("__Internal")]
    private static extern void MUO_ExposeFS();
#endif

    public static IEnumerator SyncToIndexedDB(string reason, float timeoutSeconds = 10f, Action<bool> onDone = null)
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        // Expose FS for debugging so user can inspect FS.readdir via MUO_FS
        MUO_ExposeFS();
        Debug.Log($"[WebGLSync] Begin sync ({reason})");
        MUO_BeginSyncFiles();

        var start = Time.realtimeSinceStartup;
        while (true)
        {
            var state = MUO_GetSyncState();
            if (state == 0)
            {
                Debug.Log($"[WebGLSync] Sync complete ({reason})");
                onDone?.Invoke(true);
                yield break;
            }
            if (state == 2)
            {
                string err = Marshal.PtrToStringAnsi(MUO_GetSyncError());
                Debug.LogError($"[WebGLSync] Sync error ({reason}) -> {err}");
                onDone?.Invoke(false);
                yield break;
            }
            if (Time.realtimeSinceStartup - start > timeoutSeconds)
            {
                Debug.LogWarning($"[WebGLSync] Sync timeout after {timeoutSeconds}s ({reason})");
                onDone?.Invoke(false);
                yield break;
            }
            yield return null;
        }
#else
        onDone?.Invoke(true);
        yield break;
#endif
    }
}

