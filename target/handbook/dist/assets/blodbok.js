(() => {
  const $ = s => document.querySelector(s);
  const all = s => Array.from(document.querySelectorAll(s));
  const root = document.documentElement, base = root.dataset.base;
  const search = $('#bb-search'), input = $('#bb-query'), results = $('#bb-results');
  const onMac = /Mac|iPhone|iPad/.test(navigator.platform);
  if (onMac && $('.find')) $('.find kbd').textContent = '⌘ K';
  let timer;
  function flash(message) {
    const toast = $('#bb-toast');
    toast.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => toast.textContent = '', 2000);
  }
  async function copy(text, success) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const field = document.createElement('textarea');
      field.value = text;
      field.style.position = 'fixed';
      document.body.append(field);
      field.select();
      const ok = document.execCommand('copy');
      field.remove();
      if (!ok) return flash('Clipboard unavailable');
    }
    flash(success);
  }
  $('#bb-copy-page')?.addEventListener('click', () => copy($('#bb-source pre').textContent, 'Markdown copied'));
  $('.permalink').onclick = () => copy(location.href, 'Link copied');
  $('.source-view')?.addEventListener('click', () => $('#bb-source').showModal());
  $('.print').onclick = () => window.print();
  // Keep every example visible when scripting is unavailable.
  let sequence = 0;
  for (const first of all('.code-choice')) {
    if (first.previousElementSibling?.matches('.code-choice')) continue;
    const panels = [];
    for (let el = first; el?.matches('.code-choice'); el = el.nextElementSibling) panels.push(el);
    if (panels.length < 2) continue;
    const bar = document.createElement('div');
    bar.className = 'code-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Code examples');
    first.before(bar);
    function select(index) {
      panels.forEach((p,i) => {
        p.hidden = index !== i;
        bar.children[i].tabIndex = p.hidden ? -1 : 0;
        bar.children[i].setAttribute('aria-selected', String(!p.hidden));
      });
    }
    panels.forEach((p,i) => {
      const tab = document.createElement('button');
      do { p.id = 'bb-example-' + (++sequence); }
      while (document.querySelectorAll('#' + p.id).length > 1 || document.getElementById(p.id + '-tab'));
      tab.id = p.id + '-tab';
      tab.textContent = p.dataset.tab;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', p.id);
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', tab.id);
      p.tabIndex = 0;
      tab.onclick = () => select(i);
      tab.onkeydown = e => {
        const n = panels.length;
        const next = {ArrowLeft:(i+n-1)%n, ArrowRight:(i+1)%n, Home:0, End:n-1}[e.key];
        if (!Number.isInteger(next)) return;
        e.preventDefault();
        select(next);
        bar.children[next].focus();
      };
      bar.append(tab);
    });
    select(0);
  }
  all('.copy-code').forEach(b => b.onclick = () => copy(b.closest('.codebox').querySelector('code').textContent, 'Code copied'));
  $('.mode').onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('blodbok-theme',root.dataset.theme); } catch {}
  };
  function menu(open) {
    document.body.classList.toggle('nav-open',open);
    $('.menu').setAttribute('aria-expanded', String(open));
    if (open) $('#bb-nav a[aria-current]')?.focus();
  }
  $('.menu').onclick = () => menu(!document.body.classList.contains('nav-open'));
  $('.shade').onclick = () => menu(false);
  const current = $('#bb-nav a[aria-current]');
  if (current && current.offsetTop > $('#bb-nav').clientHeight - 100) $('#bb-nav').scrollTop = current.offsetTop - 140;
  all('dialog').forEach(d => {
    d.querySelector('.dismiss').onclick = () => d.close();
    d.addEventListener('click',e => { if (e.target === d) d.close(); });
  });
  const zoom = $('#bb-zoom'), large = $('#bb-zoom img');
  large.onclick = () => zoom.close();
  all('article img').forEach(image => {
    if (image.closest('a')) return;
    image.tabIndex = 0;
    image.setAttribute('role','button');
    image.setAttribute('aria-label','Enlarge ' + (image.alt || 'image'));
    image.onclick = () => {
      large.src = image.src;
      large.alt = image.alt;
      large.classList.toggle('vector', /\.svg$/i.test(image.src) || image.src.startsWith('data:image/svg'));
      $('#bb-zoom p').textContent = image.title || image.alt;
      zoom.showModal();
    };
    image.onkeydown = e => { if (['Enter',' '].includes(e.key)) {e.preventDefault();image.click();} };
  });
  for (const h of all('article :is(h2,h3,h4,h5,h6)[id]')) {
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.className = 'anchor';
    a.textContent = '#';
    a.ariaLabel = 'Link to ' + h.textContent;
    h.append(a);
  }
  const contents = all('aside nav a').map(a => [a,document.getElementById(decodeURIComponent(a.hash.slice(1)))]);
  let active;
  function follow() {
    let next = contents[0][0];
    for (const [a,h] of contents) if (h && h.getBoundingClientRect().top <= 120) next = a;
    if (scrollY > 0 && scrollY + innerHeight >= root.scrollHeight-2) next = contents.at(-1)[0];
    if (active !== next) {
      active?.removeAttribute('aria-current');
      active = next;
      active.setAttribute('aria-current','location');
    }
  }
  addEventListener('scroll',follow,{passive:true});
  addEventListener('load',follow);
  follow();

  // Load the local section index only when the reader first asks to search.
  let entries,loading,chosen;
  const fold = text => text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  function message(text) {
    const p = document.createElement('p');
    p.textContent = text;
    results.replaceChildren(p);
  }
  function highlight(index) {
    const links = results.querySelectorAll('a');
    if (!links.length) return;
    chosen = (index+links.length)%links.length;
    links.forEach((a,i) => a.classList.toggle('chosen',i===chosen));
    links[chosen].scrollIntoView({block:'nearest'});
    input.setAttribute('aria-activedescendant',links[chosen].id);
  }
  function update() {
    if (!entries) return;
    const needle = fold(input.value.trim());
    const words = needle.split(/\s+/).filter(Boolean);
    const hits = [];
    for (const item of entries) {
      const {title,sub,text,row} = item;
      if (!needle && sub) continue;
      let score = title===needle?120:sub===needle?90:title.startsWith(needle)?40:0;
      let matches = true;
      for (const word of words) {
        if (title.includes(word)) score += 15;
        else if (sub.includes(word)) score += 10;
        else if (text.includes(word)) score += 2;
        else {matches=false;break;}
      }
      if (matches) hits.push({score:score+(sub?0:3),row,text});
    }
    results.replaceChildren();
    if (!hits.length) return message('No matching sections. Try a shorter search.');
    if (needle) hits.sort((a,b) => b.score-a.score);
    for (const [i,{row:[url,title,section,body,group],text}] of hits.slice(0,14).entries()) {
      const a = document.createElement('a'), detail = document.createElement('small');
      a.id = 'hit-'+i;
      a.href = url[0]==='/' ? url : base+url;
      a.textContent = section ? title+' › '+section : title;
      const hit = words.map(w => text.indexOf(w)).find(n => n>=0) || 0;
      detail.textContent = !needle ? group : (hit>36?'…':'')+body.slice(Math.max(hit-36,0),hit+125);
      a.append(detail);
      a.onclick = () => search.close();
      results.append(a);
    }
    results.scrollTop = 0;
    highlight(0);
  }
  async function openSearch() {
    menu(false);
    if (!search.open) search.showModal();
    input.focus();
    input.select();
    if (!entries) {
      message('Loading search…');
      try {
        loading ??= fetch(base+'assets/search.json').then(r => {
          if (!r.ok) throw Error('No index');
          return r.json();
        });
        entries = (await loading).map(row => ({row,title:fold(row[1]),sub:fold(row[2]),text:fold(row[3])}));
      } catch {
        loading = null;
        return message('Search index unavailable. Open the site through a web server.');
      }
    }
    update();
  }
  $('.find')?.addEventListener('click', openSearch);
  input.oninput = update;
  input.onkeydown = e => {
    if (e.key==='Escape') { e.preventDefault(); search.close(); return; }
    if (e.key==='ArrowDown'||e.key==='ArrowUp') {
      e.preventDefault();highlight(chosen+(e.key==='ArrowDown'?1:-1));
    } else if (e.key==='Enter') results.querySelector('.chosen')?.click();
  };
  document.addEventListener('keydown',e => {
    if (e.key==='Escape' && document.body.classList.contains('nav-open')) {
      menu(false);$('.menu').focus();
    }
    if (((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k') ||
        (e.key==='/' && !e.ctrlKey && !e.metaKey && !e.altKey && e.target!==input)) {
      if (!$('.find') || $('#bb-zoom').open || $('#bb-source')?.open) return;
      e.preventDefault();openSearch();
    }
  });
  if (root.hasAttribute('data-live')) {
    const revision=root.dataset.live;
    setInterval(async () => {
      try {
        const r = await fetch('/_blodbok/revision');
        if (!r.ok) return;
        const next = await r.text();
        if (revision && revision !== next) location.reload();
      } catch {}
    }, 700);
  }
})();
