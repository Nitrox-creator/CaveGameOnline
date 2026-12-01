# CaveGameOnline

A small, original, browser-playable voxel sandbox. It runs as a static site: no server, account, or build step is required.

## Play locally

Open `index.html` in a recent browser, or serve this directory with any static file server.

## Controls

- **WASD / arrow keys**: move
- **Left click** a nearby tile or **E**: mine
- **Right click** a nearby tile or **Q**: place the selected block
- **1–6**: select a hotbar slot
- **F**: interact with nearby animals
- **Space**: repel a nearby shadow
- **R**: eat an apple to restore health and energy
- **Escape**: pause

The world is 96 × 96 tiles and is generated from a displayed seed. Progress is kept in this browser and can be exported to, or imported from, a JSON save file using the **Save** panel.

## Java mods

The **Java mods** panel contains an editable Fabric mod starter and downloads its Java source and `fabric.mod.json`. GitHub Pages serves static browser files; it cannot run Java mods in the game. The exported starter is for a separate Fabric 1.21.1 development project and must be compiled with the Fabric toolchain before it can be used in a Java game.

## Publish on GitHub Pages

The included `.github/workflows/pages.yml` workflow deploys the repository root to GitHub Pages on pushes to `main`. In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions**.

## License

This project is an original prototype and is not affiliated with Mojang or Microsoft.
