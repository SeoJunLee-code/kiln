# Marble

Make a 3D game of a marble that is rolled over platforms, complete and pleasant to play. The view is 960 x 540 pixels, 60 steps a second.

- A blue marble of radius 0.5 metres rolls by physics on platforms that float in the air, seen from behind and above by a camera that follows it, with light and shadow.
- The arrow keys push it: Up away from the viewer, Down back, Left and Right to the sides. It gets no faster than about 8 metres a second.
- Five yellow coins stand on the platforms. Rolling into one takes it. The coins left are yellow squares at the top left of the view.
- The platforms are joined by a ramp, by a narrow bridge and by a lift that goes up and down by itself.
- When all five are taken a green gate appears on the last platform. Rolling into it wins.
- A marble that falls off comes back to the start, and the coins taken stay taken. The third fall ends the game as lost. The falls left are blue squares at the top right.
- A title page (Enter starts) and an end page that says won or lost and the seconds played (Enter plays again).
- A program `verify` in the game folder checks all this by itself and ends with 0 when it holds.
