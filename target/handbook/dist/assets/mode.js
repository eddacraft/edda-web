(() => {
  const root = document.documentElement;
  let mode = root.dataset.theme;
  try { mode = localStorage.getItem('blodbok-theme') || mode; } catch {}
  if (mode === 'system') mode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  root.dataset.theme = mode === 'dark' ? 'dark' : 'light';
})();
