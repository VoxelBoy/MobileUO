mergeInto(LibraryManager.library, {
    MUO_BeginSyncFiles: function () {
        if (typeof FS === "undefined") {
            console.warn("MUO_BeginSyncFiles: FS not available");
            Module["muoSyncState"] = 2;
            Module["muoSyncError"] = "FS undefined";
            return;
        }
        Module["muoSyncState"] = 1; // 0=done,1=pending,2=error
        Module["muoSyncError"] = "";
        FS.syncfs(false, function (err) {
            if (err) {
                var msg = (err && err.message) ? err.message : ("" + err);
                console.error("MUO_BeginSyncFiles syncfs error", msg, err);
                Module["muoSyncState"] = 2;
                Module["muoSyncError"] = msg;
            } else {
                Module["muoSyncState"] = 0;
                Module["muoSyncError"] = "";
            }
        });
    },
    MUO_GetSyncState: function () {
        if (typeof Module["muoSyncState"] === "undefined") {
            return 0;
        }
        return Module["muoSyncState"];
    },
    MUO_GetSyncError: function () {
        if (typeof Module["muoSyncError"] === "undefined") {
            return 0;
        }
        var msg = Module["muoSyncError"];
        var lengthBytes = lengthBytesUTF8(msg) + 1;
        var stringOnWasmHeap = _malloc(lengthBytes);
        stringToUTF8(msg, stringOnWasmHeap, lengthBytes);
        return stringOnWasmHeap;
    },

    MUO_ExposeFS: function () {
        if (typeof FS !== "undefined") {
            // Expose FS on window for debugging
            if (typeof window !== "undefined") {
                window.MUO_FS = FS;
                console.log("MUO_FS exposed on window");
            }
        } else {
            console.warn("MUO_ExposeFS: FS not available yet");
        }
    }
});

