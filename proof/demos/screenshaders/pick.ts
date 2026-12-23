// Which shader the whole view has: the buttons' events go to the next or the one before, round again at the ends.
const ALL = ['vignette.gdshader', 'blur.gdshader', 'pixelize.gdshader', 'whirl.gdshader', 'sepia.gdshader', 'negative.gdshader', 'contrast.gdshader', 'mirage.gdshader', 'film.gdshader', 'crt.gdshader'];

export default (k) => {
  k.system((w) => {
    const s = w.get(w.ids.get('effect'), 'shader');
    for (const e of w.events) if (e.tick === w.tick && (e.name === 'next' || e.name === 'prev')) {
      s.file = ALL[(ALL.indexOf(s.file) + (e.name === 'next' ? 1 : ALL.length - 1)) % ALL.length];
      w.get(w.ids.get('name'), 'label').text = s.file.slice(0, -9);
    }
  }, 'post');
};
