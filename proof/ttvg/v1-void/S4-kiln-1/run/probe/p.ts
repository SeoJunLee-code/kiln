export default (k) => {
  k.system((w) => {
    if (w.tick === 2 || w.tick === 3) { console.log(w.tick, JSON.stringify(w.pressed), String(w.on)); }
  });
};
