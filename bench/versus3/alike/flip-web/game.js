import { click, deal } from './deck.js';
const m = document.getElementById('m');
let screen = 'title', large = localStorage.getItem('large') === '1', cards = [], open = [], timer = 0;
function show(html) { m.innerHTML = html; }
function title() { screen = 'title'; show('<div class="bar" style="background:#20D0FF"></div><h1>Memory</h1><p>Enter to start</p>'); }
function menu() {
  screen = 'menu'; clearTimeout(timer);
  show(`<h1>Memory</h1><button id="play" style="background:#20D040">Play</button><button id="size" style="background:#3050FF;color:#fff">Size</button><button id="help" style="background:#FF9020">Help</button><p>${large ? 'Large: 12 cards' : 'Small: 6 cards'}</p>`);
  document.getElementById('play').onclick = play;
  document.getElementById('size').onclick = () => { large = !large; localStorage.setItem('large', large ? '1' : '0'); menu(); };
  document.getElementById('help').onclick = help;
}
function help() {
  screen = 'help';
  show('<h1>Rules</h1><p>Turn over two cards at a time. Two of one colour stay up. Find all the pairs.</p><button id="back" style="background:#FFE020">Back</button>');
  document.getElementById('back').onclick = menu;
}
function play() { screen = 'play'; cards = deal(large, Math.random); open = []; table(); }
function table() {
  show(`<div id="cards" style="grid-template-columns:repeat(${large ? 4 : 3},100px)">${cards.map((c) => `<div class="card"><div><i></i><i style="background:${c.colour}"></i></div></div>`).join('')}</div>`);
  [...document.querySelectorAll('.card')].forEach((e, i) => { e.onclick = () => { turn(i); }; });
}
function faces() { [...document.querySelectorAll('.card')].forEach((e, i) => { e.classList.toggle('up', cards[i].up); }); }
function turn(i) {
  const what = click(cards, open, i);
  if (!what) return;
  faces();
  if (what === 'miss') timer = setTimeout(() => { for (const o of open) cards[o].up = false; open = []; faces(); }, 1000);
  if (what === 'done') timer = setTimeout(end, 1000);
}
function end() { screen = 'end'; show('<div class="bar" style="background:#FF30D0"></div><h1>All found</h1><p>Enter for a new game, Escape for the menu</p>'); }
addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && screen === 'title') menu();
  else if (e.key === 'Enter' && screen === 'end') play();
  else if (e.key === 'Escape' && (screen === 'play' || screen === 'end')) menu();
});
title();
