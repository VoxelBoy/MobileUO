# OpenWebUO

A web-based Ultima Online client that enables cross-platform gameplay through your browser.

## Overview

OpenWebUO is a fork of **MobileUO** adapted to run entirely in web browsers using Unity WebGL. Play Ultima Online seamlessly across devices and platforms without requiring platform-specific installations.

## Features

- 🌐 **Web-Based**: Runs entirely in modern web browsers via Unity WebGL
- 📱 **Cross-Platform**: Play on desktop, tablet, or mobile devices
- 🔌 **WebSocket Support**: Direct connection to UO game servers via WebSocket proxy
- 📦 **Modular Architecture**: Built on proven foundations from ClassicUO and TazUO
- 🎮 **Full Client Features**: Complete Ultima Online client experience in the browser

## Getting Started

### Prerequisites

- A legally obtained copy of the Ultima Online Classic Client (for game assets)
- Node.js (for running the development server)
- Unity (for building the WebGL client)

### Development Server

The project includes a development server that provides:
- Unity WebGL build hosting
- Game data file HTTP downloads
- WebSocket proxy to UO game servers

See `web/dev-server/README.md` for detailed setup instructions.

### Quick Start

**Checkout feat branch**:
Check out branch feat/web-client
Check out ClassicUO feat/web-client

**Build**: 
Open MobileUO project in Unity3D 6000.0.64f1. Build Profile -> Build
Build path: '/Users/forrrest/projects/MobileUO/web/UO_land_of_maple_client2025/Ultima Online Classic'

**Startup dev-server**:
Open terminal.
```shell
cd ~/projects/MobileUO/web/UO_land_of_maple_client2025/Ultima Online Classic
http-server ./ -p 8080
```
Open url: http://192.168.1.209:8080/web_client_decompression_fallback/
Setup up server profile, download game files, start game.

**Note:**
UO Adventure encounters issue that game map is massy. Official branch running on mobile gets the same issue.

## Project Structure

```
MobileUO/
├── Assets/          # Unity project assets and scripts
├── external/        # External dependencies (ClassicUO, etc.)
├── web/            # Web-related files and dev server
└── documents/      # Project documentation
```

## Credits & Acknowledgments

This project is built upon the excellent work of:

- **[ClassicUO](https://github.com/andreakarasho/ClassicUO)** - The original .NET Ultima Online client
- **[TazUO](https://github.com/jsebold666/TazUO)** - Enhanced ClassicUO fork with additional features
- **[MobileUO](https://github.com/VoxelBoy/MobileUO)** - Mobile adaptation of TazUO
- **[openuo-online](https://github.com/openuo-online)** - OpenUO community projects

We extend our gratitude to all contributors and the Ultima Online community.

## License

This work is released under the **GPLv3** license.

**Important**: This project does not distribute any copyrighted game assets. You must legally obtain a copy of the Ultima Online Classic Client to use this client.

---

**Ultima Online®** © 2020 Electronic Arts Inc. All Rights Reserved.
