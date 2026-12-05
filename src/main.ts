import './style.css';
import { Game } from './game';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
const nameEl = document.querySelector<HTMLInputElement>('#name');
const live = document.querySelector<HTMLElement>('#live');
if (!canvas || !nameEl || !live) throw new Error('MiniBackrooms is missing its page.');

const game = new Game(canvas, nameEl, live);
game.start();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
}
