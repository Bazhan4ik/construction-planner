# House planner

Run `npm start`. It picks a free port, opens the planner in your browser and prints the address. Press Ctrl+C to stop.
If it says another Vite process was found, the planner is already running: open the address in that message.
On a new computer, run `npm install` once first. Double-clicking `Open Sunroom Planner.command` does the same thing.

## Build

- Pick something from the list over the house (window, door, skylight, vent and so on), then click the wall or roof where it goes. You can also drag it there.
- It lines up with what's already on the house. Hold Alt to place it freely. It turns red, and says why, where it doesn't fit.
- Click anything on the house to change its size, type or position. Drag it to move it. Arrow keys move it 1 cm, or 10 cm with Shift. Delete removes it.
- Click a wall or roof to change that part of the house: its size, height and roof.
- Cmd+Z undoes, Shift+Cmd+Z redoes, Cmd+D copies.

## Versions

- Open the version list at the top right to switch between the current house and every saved version.
- **Save version** keeps the open one as it is. Changing a saved version starts a new one, so you can always go back.
- **Current**, the version's name and **See-through** at the top left switch what the 3D view shows. See-through puts the new parts, slightly transparent, over the current house.
- To correct a measurement of the real house, open "Current house" and change it there. Every version follows.
- The lot and the prices are shared by every version.

## Files

- `house-plan.json` is the current house, the lot and the versions that come with the planner. Sizes are in metres. When this file changes, the app adds what's new and keeps your own versions.
- `saved-edits.json` appears once you use the planner. It holds your versions and changes, whichever port it runs on.

## Code

React and TypeScript, with three.js for the 3D view and zustand for the app's state.

- `src/model/` is the house itself, with no screen code: measurements, where things fit (`placement.ts`), what can be added (`catalog.ts`), versions, rules (`rules.ts`, with a link to the source for each) and quantities (`costs.ts`).
- `src/scene/` draws it in 3D. `editor.ts` handles adding, picking and dragging.
- `src/store.ts` holds the open plan, undo and everything the buttons do.
- `src/ui/` is the panel and the controls over the 3D view.

To add a new kind of thing, describe it in `catalog.ts`, draw it in `src/scene/items.ts`, give it an icon in `src/ui/icons.tsx` and a material line in `costs.ts`.

- `npm test` checks the measurements, placement, versions, rules and cost math. `npm run typecheck` checks the types.
- `npm run build` makes `dist/index.html`, a single file that can be emailed and opened by double-clicking.
- `npm run format` tidies the code.

## Where the sizes come from

- Measured with a tape: front 8.00 m (3.65 m recess and 4.35 m front room), recess 3.05 m deep, side 7.50 m, eaves 3.00 m and front peak 4.35 m above the ground.
- Worked out from three photos: main ridge height, overhangs, windows, doors, porch, steps, skylights, garage.
- Guessed: lot size, the house's position on it, garage depth, zone, and which way the front faces.
- New front, given: one 8.00 m wall, a 1.75 m door unit in the middle, a window on each side, and a roof triangle as high as the main roof.
- New front, guessed: window sizes, door height, side and top glass sizes, front steps.
