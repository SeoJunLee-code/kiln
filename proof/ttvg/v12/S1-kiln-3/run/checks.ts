export default (c) => {
  c.row(1, (p) => p.screen().has('Press Enter') && p.screen().has('Best') ? p.pass(p.screen().read()) : p.fail(p.screen().read()));
  c.row(2, (p) => {
    p.tap('Enter').wait(2);
    const s = p.screen();
    return p.pass(s.read());
  });
  c.row(6, (p) => {
    p.tap('Enter').wait(15);
    const s = p.screen();
    return p.pass(s.read());
  });
  c.row(9, (p) => {
    p.tap('Enter').wait(1);
    p.tap('p').wait(1);
    const a = p.screen().read();
    p.wait(2);
    const b = p.screen().read();
    return p.pass(a + ' || ' + b);
  });
};
