// Keep one workspace visible, while retaining its filters and selected point between visits.
(() => {
  const nav = document.getElementById('section-menu');
  const toggle = document.getElementById('menu-toggle');
  const links = Array.from(nav.querySelectorAll('a'));
  const views = Array.from(document.querySelectorAll('main > [data-view]'));
  const sections = new Map(links.map(link => [link.hash.slice(1), link]));
  const main = document.getElementById('contenido');

  function closeMenu(returnFocus = false) {
    toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggle.focus();
  }

  function route(focus = true) {
    let slug = location.hash.slice(1) || 'inicio';
    const showModel = slug === 'modelo';
    if (showModel) slug = 'inicio';
    if (slug === 'contenido') slug = document.body.dataset.view || 'inicio';
    if (!sections.has(slug)) slug = 'inicio';
    for (const view of views) view.hidden = view.dataset.view !== slug;
    for (const [id, link] of sections) {
      if (id === slug) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    document.body.dataset.view = slug;
    document.title = sections.get(slug).textContent + ' · AgroPacha';
    closeMenu();
    const page = document.getElementById(showModel ? 'modelo' : slug);
    if (showModel) page.scrollIntoView({block: 'start', behavior: 'instant'});
    else window.scrollTo({top: 0, behavior: 'instant'});
    const heading = document.getElementById(page.getAttribute('aria-labelledby'));
    if (focus && !document.getElementById('site').inert) {
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
    }
    document.dispatchEvent(new CustomEvent('pacha:view', {detail:slug}));
  }

  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('click', event => {
    if (!nav.contains(event.target) && !toggle.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') closeMenu(true);
  });
  nav.addEventListener('click', event => {
    if (event.target.closest('a')?.hash === (location.hash || '#inicio')) route();
  });
  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
  const modelSwipe = document.getElementById('model-swipe');
  function updateModelMap() {
    const share = modelSwipe.valueAsNumber;
    document.getElementById('model-map').style.setProperty('--split', share + '%');
    modelSwipe.setAttribute('aria-valuetext', share + ' % GFS, ' + (100 - share) + ' % modelo regional');
  }
  modelSwipe.addEventListener('input', updateModelMap);
  updateModelMap();
  window.addEventListener('hashchange', () => route());
  route(false);
})();
