mergeInto(LibraryManager.library, {
    GetCurrentPageUrl: function () {
        if (typeof window !== "undefined" && window.location) {
            var url = window.location.href;
            var lengthBytes = lengthBytesUTF8(url) + 1;
            var stringOnWasmHeap = _malloc(lengthBytes);
            stringToUTF8(url, stringOnWasmHeap, lengthBytes);
            return stringOnWasmHeap;
        }
        return 0;
    },
    
    MUO_WebSocket_Create: function (urlPtr, socketId) {
        var url = UTF8ToString(urlPtr);
        if (typeof WebSocket === "undefined") {
            console.error("MUO_WebSocket_Create: WebSocket not available");
            return 0;
        }
        
        try {
            var ws = new WebSocket(url);
            var id = socketId;
            
            // Store socket in Module
            if (!Module["muoWebSockets"]) {
                Module["muoWebSockets"] = {};
            }
            Module["muoWebSockets"][id] = ws;
            
            // Connection state: 0=connecting, 1=open, 2=closing, 3=closed
            Module["muoWebSocketState_" + id] = 0;
            Module["muoWebSocketError_" + id] = "";
            
            ws.onopen = function() {
                Module["muoWebSocketState_" + id] = 1;
                console.log("[WebSocket] Connected: " + id);
            };
            
            ws.onerror = function(error) {
                Module["muoWebSocketState_" + id] = 3;
                var errMsg = error.message || "Unknown error";
                Module["muoWebSocketError_" + id] = errMsg;
                console.error("[WebSocket] Error " + id + ":", errMsg);
            };
            
            ws.onclose = function(event) {
                Module["muoWebSocketState_" + id] = 3;
                var reason = event.reason || "Closed";
                Module["muoWebSocketError_" + id] = reason;
                console.log("[WebSocket] Closed " + id + ":", reason, "code:", event.code);
            };
            
            ws.onmessage = function(event) {
                // Store message data for C# to retrieve
                if (!Module["muoWebSocketMessages_" + id]) {
                    Module["muoWebSocketMessages_" + id] = [];
                }
                
                if (event.data instanceof ArrayBuffer) {
                    Module["muoWebSocketMessages_" + id].push({
                        data: new Uint8Array(event.data),
                        isBinary: true
                    });
                } else if (event.data instanceof Blob) {
                    // Convert Blob to ArrayBuffer (async, but we'll handle it)
                    var reader = new FileReader();
                    reader.onload = function() {
                        if (!Module["muoWebSocketMessages_" + id]) {
                            Module["muoWebSocketMessages_" + id] = [];
                        }
                        Module["muoWebSocketMessages_" + id].push({
                            data: new Uint8Array(reader.result),
                            isBinary: true
                        });
                    };
                    reader.readAsArrayBuffer(event.data);
                } else {
                    // Text message (shouldn't happen for UO, but handle it)
                    console.warn("[WebSocket] Received text message, expected binary");
                }
            };
            
            return 1; // Success
        } catch (e) {
            console.error("MUO_WebSocket_Create error:", e);
            return 0;
        }
    },
    
    MUO_WebSocket_GetState: function (socketId) {
        var state = Module["muoWebSocketState_" + socketId];
        if (typeof state === "undefined") {
            return 3; // Closed
        }
        return state;
    },
    
    MUO_WebSocket_GetError: function (socketId) {
        var err = Module["muoWebSocketError_" + socketId] || "";
        if (err === "") {
            return 0;
        }
        var lengthBytes = lengthBytesUTF8(err) + 1;
        var stringOnWasmHeap = _malloc(lengthBytes);
        stringToUTF8(err, stringOnWasmHeap, lengthBytes);
        return stringOnWasmHeap;
    },
    
    MUO_WebSocket_Send: function (socketId, dataPtr, length) {
        var ws = Module["muoWebSockets"] && Module["muoWebSockets"][socketId];
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            return 0;
        }
        
        try {
            // Copy data from WASM heap to JavaScript ArrayBuffer
            var data = new Uint8Array(length);
            for (var i = 0; i < length; i++) {
                data[i] = HEAP8[dataPtr + i];
            }
            
            ws.send(data.buffer);
            return 1; // Success
        } catch (e) {
            console.error("[WebSocket] Send error:", e);
            return 0;
        }
    },
    
    MUO_WebSocket_HasMessage: function (socketId) {
        var messages = Module["muoWebSocketMessages_" + socketId];
        return (messages && messages.length > 0) ? 1 : 0;
    },
    
    MUO_WebSocket_GetMessage: function (socketId, bufferPtr, maxLength) {
        var messages = Module["muoWebSocketMessages_" + socketId];
        if (!messages || messages.length === 0) {
            return 0;
        }
        
        var message = messages.shift();
        if (!message || !message.data) {
            return 0;
        }
        
        var data = message.data;
        var length = Math.min(data.length, maxLength);
        
        // Copy data to WASM heap
        for (var i = 0; i < length; i++) {
            HEAP8[bufferPtr + i] = data[i];
        }
        
        return length;
    },
    
    MUO_WebSocket_Close: function (socketId) {
        var ws = Module["muoWebSockets"] && Module["muoWebSockets"][socketId];
        if (ws) {
            try {
                ws.close();
            } catch (e) {
                console.error("[WebSocket] Close error:", e);
            }
            delete Module["muoWebSockets"][socketId];
            delete Module["muoWebSocketState_" + socketId];
            delete Module["muoWebSocketError_" + socketId];
            delete Module["muoWebSocketMessages_" + socketId];
        }
        return 1;
    }
});

