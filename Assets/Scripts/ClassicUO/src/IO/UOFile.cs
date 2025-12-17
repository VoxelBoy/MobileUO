#region license
// Copyright (C) 2020 ClassicUO Development Community on Github
// 
// This project is an alternative client for the game Ultima Online.
// The goal of this is to develop a lightweight client considering
// new technologies.
// 
//  This program is free software: you can redistribute it and/or modify
//  it under the terms of the GNU General Public License as published by
//  the Free Software Foundation, either version 3 of the License, or
//  (at your option) any later version.
// 
//  This program is distributed in the hope that it will be useful,
//  but WITHOUT ANY WARRANTY; without even the implied warranty of
//  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//  GNU General Public License for more details.
// 
//  You should have received a copy of the GNU General Public License
//  along with this program.  If not, see <https://www.gnu.org/licenses/>.
#endregion

using System;
using System.IO;
using System.Runtime.InteropServices;
using System.IO.MemoryMappedFiles;
using System.Runtime.CompilerServices;
using ClassicUO.Utility;
using ClassicUO.Utility.Logging;

namespace ClassicUO.IO
{
    internal unsafe class UOFile : DataReader
    {
        private protected MemoryMappedViewAccessor _accessor;
        private protected MemoryMappedFile _file;

        public UOFile(string filepath, bool loadfile = false)
        {
            FilePath = filepath;

            if (loadfile)
                Load();
        }

        public string FilePath { get; private protected set; }


        protected virtual void Load()
        {
            Log.Trace( $"Loading file:\t\t{FilePath}");

            FileInfo fileInfo = new FileInfo(FilePath);

            if (!fileInfo.Exists)
            {
                Log.Error( $"{FilePath}  not exists.");

                return;
            }

            long size = fileInfo.Length;

            if (size > 0)
            {
#if UNITY_WEBGL
                // MemoryMappedFile is not supported on WebGL; read the file into managed memory.
                byte[] data = File.ReadAllBytes(fileInfo.FullName);
                SetData(data, data.LongLength);
#else
                _file = MemoryMappedFile.CreateFromFile(File.Open(fileInfo.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite), null, 0, MemoryMappedFileAccess.Read, HandleInheritability.None, false);
                _accessor = _file.CreateViewAccessor(0, size, MemoryMappedFileAccess.Read);

                byte* ptr = null;

                try
                {
                    _accessor.SafeMemoryMappedViewHandle.AcquirePointer(ref ptr);
                    SetData(ptr, (long) _accessor.SafeMemoryMappedViewHandle.ByteLength);
                }
                catch
                {
                    _accessor.SafeMemoryMappedViewHandle.ReleasePointer();

                    throw new Exception("Something goes wrong...");
                }
#endif
                Log.Trace($"Loaded:\t\t{FilePath} ({size} bytes)");
            }
            else
            {
                Log.Error( $"{FilePath}  size must be > 0");
            }
        }

        public virtual void FillEntries(ref UOFileIndex[] entries)
        {

        }

        public virtual void Dispose()
        {
#if UNITY_WEBGL
            ReleaseData();
#else
            _accessor?.SafeMemoryMappedViewHandle.ReleasePointer();
            _accessor?.Dispose();
            _accessor = null;
            _file?.Dispose();
            _file = null;
#endif
            Log.Trace( $"Unloaded:\t\t{FilePath}");
        }


        [MethodImpl(256)]
        internal void Fill(ref byte[] buffer, int count)
        {
            byte* ptr = (byte*) PositionAddress;
            for (int i = 0; i < count; i++)
            {
                buffer[i] = ptr[i];
            }

            Position += count;
        }

        [MethodImpl(256)]
        internal T[] ReadArray<T>(int count) where T : struct
        {
            T[] t = ReadArray<T>(Position, count);
            Position += UnsafeMemoryManager.SizeOf<T>() * count;

            return t;
        }

        [MethodImpl(256)]
        internal T[] ReadArray<T>(long position, int count) where T : struct
        {
            T[] array = new T[count];
            if (_accessor == null || _accessor.SafeMemoryMappedViewHandle == null || _accessor.SafeMemoryMappedViewHandle.IsClosed)
            {
                // Fallback for WebGL / non-mmap / disposed accessor: copy from pinned buffer
                unsafe
                {
                    byte* src = (byte*)StartAddress + position;
                    GCHandle handle = GCHandle.Alloc(array, GCHandleType.Pinned);
                    try
                    {
                        void* dst = (void*)handle.AddrOfPinnedObject();
                        Buffer.MemoryCopy(src, dst, UnsafeMemoryManager.SizeOf<T>() * count, UnsafeMemoryManager.SizeOf<T>() * count);
                    }
                    finally
                    {
                        handle.Free();
                    }
                }
            }
            else
            {
                _accessor.ReadArray(position, array, 0, count);
            }
            return array;
        }

        [MethodImpl(256)]
        internal T ReadStruct<T>(long position) where T : struct
        {
            T s;
            if (_accessor == null || _accessor.SafeMemoryMappedViewHandle == null || _accessor.SafeMemoryMappedViewHandle.IsClosed)
            {
                unsafe
                {
                    byte* src = (byte*)StartAddress + position;
                    s = UnsafeMemoryManager.ToStruct<T>((IntPtr)src);
                }
            }
            else
            {
                _accessor.Read(position, out s);
            }
            return s;
        }
    }
}