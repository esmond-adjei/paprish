# 015: 3D mode and the depth stack

Date: 12 December 2026. Status: built (milestone M6).

The 3D button, or the D key, tilts any view up into 3D. The fifth view, the depth stack, exists only in 3D.

## How it works

- **One engine, two cameras.** Every topic, note and floor carries a height. The flat camera ignores it. The 3D camera is a perspective camera circling a target. Tilting in starts with that camera looking straight down at exactly what the flat map showed, then over 500 ms it tilts and the heights grow from zero. Tilting out runs the same path backwards and hands over to the flat camera at the same place and zoom.
- **Heights per view.** Mind map and layers: deeper topics sit lower, so the tree becomes a cone or a staircase. Argument: each column a step higher, evidence lowest and the thesis on top. Citations: the paper's own topics on a raised plane above the work they cite.
- **Depth stack.** One translucent floor per level of the paper: the main claim on top, then main points, details and finer details, and the source sentences on the bottom floor. Each floor is a balanced grid in reading order, so children sit roughly under their parents, and threads join each topic to its children on the floor below. Scrolling dives the camera down through the floors; floors above it fade away. Flattening the stack shows the layers view, its 2D form.
- **Drawing.** In 3D, topics write depth, so lines and lower floors pass behind them; floors, lines and text draw after. Picking projects each topic's corners to the screen and takes the nearest one under the pointer.
- **Controls.** Drag to turn, right-drag or shift-drag to move, wheel or pinch to zoom (in the stack, the wheel dives and Ctrl or pinch zooms), double-click a topic to fly to it, R to reset. Clicking selects as in 2D. A note on the bar lists these while 3D is on.

## Measured

At 2,000 topics and 5,000 relations, orbiting the 3D mind map and diving the depth stack both hold 60 fps on this machine's integrated GPU; the target is 30. `make bench` runs both.

## Deviations from the brief

- **D toggles 3D, not 3.** Keys 1 to 5 switch views, and 3 is the argument view.
- **Left-drag turns.** The brief put orbit on right-drag. Nothing can be rearranged in 3D, so the main button is free, and turning with it is what most 3D viewers do. Right-drag and shift-drag move. With no drag to refuse, there is no "switch to 2D" hint.
- **Topics lie flat on their level instead of turning to face the camera.** Flat cards keep each level readable as a level, which is the point of the stack. Tilting stops at 75 degrees from straight down, so text never turns edge-on.
- **The 3D argument graph keeps its columns as steps, not a 3D force layout.** It reads the same as the 2D graph, topics keep their places when switching, and it needs no force simulation.
- **Relations keep their 2D curves and rise in a straight line between heights**, rather than becoming arcs.
