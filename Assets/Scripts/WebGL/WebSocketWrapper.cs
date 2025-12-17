using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace ClassicUO.Network
{
#if UNITY_WEBGL && !UNITY_EDITOR
    /// <summary>
    /// WebSocket wrapper for Unity WebGL that mimics Socket interface
    /// </summary>
    internal sealed class WebSocketWrapper
    {
        private static int _nextSocketId = 1;
        private int _socketId;
        private string _url;
        private bool _isConnected;
        private byte[] _recvBuffer;
        private const int BUFF_SIZE = 0x80000; // Same as NetClient

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_Create(IntPtr url, int socketId);

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_GetState(int socketId);

        [DllImport("__Internal")]
        private static extern IntPtr MUO_WebSocket_GetError(int socketId);

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_Send(int socketId, IntPtr data, int length);

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_HasMessage(int socketId);

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_GetMessage(int socketId, IntPtr buffer, int maxLength);

        [DllImport("__Internal")]
        private static extern int MUO_WebSocket_Close(int socketId);

        public bool Connected => _isConnected;

        public WebSocketWrapper()
        {
            _socketId = _nextSocketId++;
            _recvBuffer = new byte[BUFF_SIZE];
        }

        public void Connect(string url)
        {
            _url = url;
            _isConnected = false;

            // Convert URL to IntPtr
            byte[] urlBytes = System.Text.Encoding.UTF8.GetBytes(url);
            IntPtr urlPtr = Marshal.AllocHGlobal(urlBytes.Length + 1);
            Marshal.Copy(urlBytes, 0, urlPtr, urlBytes.Length);
            Marshal.WriteByte(urlPtr, urlBytes.Length, 0); // Null terminator

            try
            {
                int result = MUO_WebSocket_Create(urlPtr, _socketId);
                if (result == 0)
                {
                    Debug.LogError($"[WebSocket] Failed to create WebSocket connection to {url}");
                }
                else
                {
                    Debug.Log($"[WebSocket] Creating connection {_socketId} to {url}");
                }
            }
            finally
            {
                Marshal.FreeHGlobal(urlPtr);
            }
        }

        public void Update()
        {
            // Check connection state
            int state = MUO_WebSocket_GetState(_socketId);
            if (state == 1 && !_isConnected)
            {
                _isConnected = true;
                Debug.Log($"[WebSocket] Connection {_socketId} opened");
            }
            else if (state == 3 && _isConnected)
            {
                _isConnected = false;
                IntPtr errorPtr = MUO_WebSocket_GetError(_socketId);
                string error = errorPtr != IntPtr.Zero ? Marshal.PtrToStringAnsi(errorPtr) : "Connection closed";
                Debug.Log($"[WebSocket] Connection {_socketId} closed: {error}");
            }
        }

        public int Receive(byte[] buffer, int offset, int size, System.Net.Sockets.SocketFlags flags)
        {
            if (!_isConnected)
                return 0;

            if (MUO_WebSocket_HasMessage(_socketId) == 0)
                return 0;

            // Allocate unmanaged memory for buffer
            IntPtr bufferPtr = Marshal.AllocHGlobal(size);
            try
            {
                int received = MUO_WebSocket_GetMessage(_socketId, bufferPtr, size);
                if (received > 0)
                {
                    Marshal.Copy(bufferPtr, buffer, offset, received);
                }
                return received;
            }
            finally
            {
                Marshal.FreeHGlobal(bufferPtr);
            }
        }

        public int Send(byte[] buffer, int offset, int size, System.Net.Sockets.SocketFlags flags)
        {
            if (!_isConnected)
                return 0;

            // Allocate unmanaged memory for buffer
            IntPtr bufferPtr = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.Copy(buffer, offset, bufferPtr, size);
                int result = MUO_WebSocket_Send(_socketId, bufferPtr, size);
                return result == 1 ? size : 0;
            }
            finally
            {
                Marshal.FreeHGlobal(bufferPtr);
            }
        }

        public void Close()
        {
            if (_socketId > 0)
            {
                MUO_WebSocket_Close(_socketId);
                _isConnected = false;
                Debug.Log($"[WebSocket] Closed connection {_socketId}");
            }
        }

        public void Shutdown(System.Net.Sockets.SocketShutdown how)
        {
            Close();
        }
    }
#endif
}

