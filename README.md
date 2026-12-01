# Vallée sauvage

An original, browser-playable voxel sandbox with a first-person view. It runs as a static site: no server, account, or build step is required.

## Play online

Visit [nitrox-creator.github.io/CaveGameOnline](http://nitrox-creator.github.io/CaveGameOnline/) to play the game.

## Play on browser
click http://nitrox-creator.github.io/CaveGameOnline/

## Play locally

Open `index.html` in a recent browser, or serve this directory with any static file server.

## Controls

- **WASD**: move; **mouse**: look around (click to capture the mouse)
- **Left click** the targeted tile or **E**: mine
- **Right click** the targeted tile or **Q**: place the selected block
- **1–6**: select a hotbar slot
- **F**: interact with nearby animals
- **Space**: repel a nearby shadow
- **R**: eat an apple to restore health and energy
- **Escape**: pause

The world is 96 × 96 tiles and is generated from a displayed seed. Progress is kept in this browser and can be exported from the **Save** panel or imported using the **Import** button.

## JavaScript mods

Open **Mods JavaScript** in the game to edit, run, import, and download a `.js` mod directly in the browser. The in-game API supports `mod:load`, `game:start`, `player:mine`, and `player:place` events, plus `api.notify`, `api.getPlayer`, `api.getInventory`, and `api.addItem`.

The editor keeps its source in this browser. Downloaded mods can be shared as JavaScript files and imported from the mod panel; importing only loads the code, and you must explicitly run it. Mods run with the browser page's permissions and are not sandboxed; only run code you trust.

## License

This project is an original prototype and is not affiliated with Mojang or Microsoft.
