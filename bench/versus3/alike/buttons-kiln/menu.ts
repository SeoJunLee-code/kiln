export default (k: any) => {
  // How long the player stayed in the menu goes on to the game, which begins its random numbers there.
  k.system((w: any) => { w.get(w.ids.get('wait'), 'tally').n++; w.get(w.ids.get('says'), 'label').text = w.get(w.ids.get('size'), 'tally').n % 2 ? 'Large:_12_cards' : 'Small:_6_cards'; });
};
