(() => {
  const PROFILE_KEY = 'ttuMarketplaceProfile';
  const LISTINGS_KEY = 'ttuMarketplaceListings';
  const defaultProfile = { id: 'local-user', name: '', photo: '' };
  function getProfile() {
    try { return { ...defaultProfile, ...(JSON.parse(sessionStorage.getItem(PROFILE_KEY) || '{}')) }; }
    catch (_) { return { ...defaultProfile }; }
  }
  function saveProfile(profile) { sessionStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); }
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'TS';
    return parts.length === 1 ? parts[0].slice(0, 1).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  const menuItems = [
    ['user-round', 'My Profile', 'profile.html'],
    ['package', 'My Listings', 'my-listings.html'],
    ['bookmark', 'Saved Items', 'Saved.html'],
    ['settings', 'Settings', 'settings.html'],
    ['info', 'About TTU Marketplace', 'about.html'],
    ['circle-help', 'Help & Support', 'help.html'],
    ['flag', 'Report a Problem', 'report-problem.html']
  ];
  function renderAvatar() {
    const profile = getProfile();
    document.querySelectorAll('.profile-avatar').forEach(button => {
      button.replaceChildren();
      if (profile.photo) {
        const img = document.createElement('img'); img.src = profile.photo; img.alt = 'Profile picture'; img.onerror = () => { button.textContent = initials(profile.name); }; button.appendChild(img);
      } else {
        const span = document.createElement('span'); span.className = 'avatar-initials'; span.textContent = initials(profile.name); button.appendChild(span);
      }
    });
  }
  function createMenu() {
    document.querySelectorAll('.profile-menu-wrap').forEach(wrap => {
      if (wrap.querySelector('.profile-dropdown')) return;
      const button = wrap.querySelector('.profile-avatar'); if (!button) return;
      const menu = document.createElement('div'); menu.className = 'profile-dropdown'; menu.hidden = true;
      const top = document.createElement('div'); top.className = 'profile-dropdown-top';
      const profile = getProfile();
      const avatar = document.createElement('div'); avatar.className = 'profile-dropdown-avatar';
      if (profile.photo) { const img = document.createElement('img'); img.src = profile.photo; img.alt = ''; avatar.appendChild(img); }
      else avatar.textContent = initials(profile.name);
      const info = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = profile.name || 'TTU Student';
      const sub = document.createElement('span'); sub.textContent = 'Manage your account';
      info.append(name, sub); top.append(avatar, info); menu.appendChild(top);
      const divider = () => { const el = document.createElement('div'); el.className = 'profile-menu-divider'; menu.appendChild(el); };
      divider();
      menuItems.forEach(([icon, label, href], index) => {
        const a = document.createElement('a'); a.className = 'profile-menu-item'; a.href = href;
        const i = document.createElement('i'); i.setAttribute('data-lucide', icon);
        const text = document.createElement('span'); text.textContent = label; a.append(i, text); menu.appendChild(a);
        if (index === 2 || index === 6) divider();
      });
      const notices = document.createElement('a');
      notices.className = 'profile-menu-item'; notices.href = 'notices.html'; notices.textContent = 'Announcements & notices'; menu.append(notices);
      const signout = document.createElement('button'); signout.type = 'button'; signout.className = 'profile-menu-item signout-item';
      const outIcon = document.createElement('i'); outIcon.setAttribute('data-lucide', 'log-out');
      const outText = document.createElement('span'); outText.textContent = 'Sign Out'; signout.append(outIcon, outText);
      signout.addEventListener('click', async () => {
        if (!confirm('Sign out of TTU Marketplace on this device?')) return;
        try {
          const { signOutOfCognito } = await import('./cognito-auth.js');
          await signOutOfCognito();
          window.location.replace('index.html');
        } catch (error) {
          console.error('Sign out failed:', error);
          alert('We could not sign you out. Please try again.');
        }
      });
      menu.appendChild(signout); wrap.appendChild(menu);
      button.onclick = event => {
        event.stopPropagation(); const opening = menu.hidden;
        document.querySelectorAll('.profile-dropdown').forEach(other => other.hidden = true);
        document.querySelectorAll('.profile-avatar').forEach(other => other.setAttribute('aria-expanded', 'false'));
        menu.hidden = !opening; button.setAttribute('aria-expanded', String(opening));
      };
      menu.addEventListener('click', event => event.stopPropagation());
    });
    if (window.lucide) window.lucide.createIcons();
  }
  document.addEventListener('click', () => {
    document.querySelectorAll('.profile-dropdown').forEach(menu => menu.hidden = true);
    document.querySelectorAll('.profile-avatar').forEach(button => button.setAttribute('aria-expanded', 'false'));
  });
  renderAvatar(); createMenu();
  function refreshDisplay(profile) {
    saveProfile(profile);
    renderAvatar();
    document.querySelectorAll('.profile-dropdown').forEach(menu => {
      const avatar = menu.querySelector('.profile-dropdown-avatar');
      avatar.replaceChildren();
      if (profile.photo) {
        const img = document.createElement('img');
        img.src = profile.photo;
        img.alt = '';
        img.onerror = () => { avatar.textContent = initials(profile.name); };
        avatar.append(img);
      } else avatar.textContent = initials(profile.name);
      menu.querySelector('.profile-dropdown-top strong').textContent = profile.name || 'TTU Student';
    });
  }
  window.addEventListener('marketplace:profile', event => refreshDisplay(event.detail));
  if (!document.querySelector('#profile-form')) {
    import('./listings-api.js').then(({request}) => request('/profile'))
      .then(result => refreshDisplay(result.profile || result))
      .catch(error => console.warn('Profile avatar unavailable', error.status));
  }
})();
