// River Bend: start the valley, the game and the screens, then run the loop.

import * as THREE from 'three';
import { render } from 'preact';
import './ui/styles.css';
import { View } from './view';
import { game } from './game';
import { App } from './ui/App';
import { loadBakedTextures } from './pixeltex';

const stage = document.getElementById('stage')!;
await loadBakedTextures();
const view = await View.create(stage);
await game.init(view);
render(<App />, document.getElementById('ui')!);

// Let a test harness (or a curious tinkerer in the console) poke at things.
Object.assign(window, { view });

const timer = new THREE.Timer();
function frame(now?: number): void {
  timer.update(now);
  const dt = Math.min(Math.max(timer.getDelta() || 0, 0), 0.05);
  game.tick(dt);
  view.frame(dt);
  requestAnimationFrame(frame);
}
frame();
