/* ==========================================================================
   Krishna's Research Hub — GSAP Typography Motion & Drawer Controller
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  // Initialize Lucide Icons
  if (window.lucide) {
    lucide.createIcons();
  }

  /* ------------------------------------------------------------------------
     1. Split Display Lines into Kinetic Character Spans
     ------------------------------------------------------------------------ */
  const titleLines = document.querySelectorAll('#heroTitle .title-line');

  titleLines.forEach((line) => {
    const rawText = line.dataset.line || line.textContent.trim();
    line.textContent = '';

    [...rawText].forEach((char) => {
      if (char === ' ') {
        const spaceSpan = document.createElement('span');
        spaceSpan.className = 'char-space';
        spaceSpan.setAttribute('aria-hidden', 'true');
        line.appendChild(spaceSpan);
        return;
      }

      const wrap = document.createElement('span');
      wrap.className = 'char-wrap';

      const charSpan = document.createElement('span');
      charSpan.className = 'char-item';
      charSpan.textContent = char;

      wrap.appendChild(charSpan);
      line.appendChild(wrap);
    });
  });

  /* ------------------------------------------------------------------------
     2. Ambient Background Orbs — Gentle Organic Float
     ------------------------------------------------------------------------ */
  gsap.to('.orb-1', {
    x: 45,
    y: 35,
    duration: 14,
    repeat: -1,
    yoyo: true,
    ease: 'sine.inOut'
  });

  gsap.to('.orb-2', {
    x: -50,
    y: 40,
    duration: 17,
    repeat: -1,
    yoyo: true,
    ease: 'sine.inOut'
  });

  gsap.to('.orb-3', {
    x: 35,
    y: -40,
    duration: 15,
    repeat: -1,
    yoyo: true,
    ease: 'sine.inOut'
  });

  /* ------------------------------------------------------------------------
     3. GSAP Typography Entrance Choreography ("Krishna's Research Hub.")
     ------------------------------------------------------------------------ */
  const heroTl = gsap.timeline({ defaults: { ease: 'expo.out' } });

  heroTl
    .from('.site-header', {
      y: -20,
      opacity: 0,
      duration: 0.75
    })
    .from(
      '.hero-meta',
      {
        y: 16,
        opacity: 0,
        duration: 0.65
      },
      '-=0.45'
    )
    .fromTo(
      '#heroTitle .char-item',
      {
        yPercent: 115,
        rotateZ: 4,
        opacity: 0
      },
      {
        yPercent: 0,
        rotateZ: 0,
        opacity: 1,
        duration: 0.95,
        stagger: {
          amount: 0.55,
          from: 'start'
        },
        clearProps: 'transform'
      },
      '-=0.35'
    )
    .from(
      '#heroTitle',
      {
        letterSpacing: '-0.015em',
        duration: 1.15,
        ease: 'power3.out'
      },
      '<'
    )
    .from(
      '.hero-bottom-bar',
      {
        y: 20,
        opacity: 0,
        duration: 0.75
      },
      '-=0.65'
    );

  /* ------------------------------------------------------------------------
     4. Subtle Interactive Character Ripple on Title Hover
     ------------------------------------------------------------------------ */
  const heroTitle = document.getElementById('heroTitle');
  const allChars = heroTitle ? heroTitle.querySelectorAll('.char-item') : [];

  if (heroTitle && allChars.length > 0) {
    heroTitle.addEventListener('pointerenter', () => {
      gsap.to(allChars, {
        y: -8,
        duration: 0.35,
        stagger: {
          each: 0.018,
          from: 'start'
        },
        ease: 'power2.out',
        yoyo: true,
        repeat: 1,
        overwrite: 'auto'
      });
    });
  }

  /* ------------------------------------------------------------------------
     5. Hamburger Drawer Controller (Provisioned Navigation)
     ------------------------------------------------------------------------ */
  const menuToggle = document.getElementById('menuToggle');
  const drawerClose = document.getElementById('drawerClose');
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const navDrawer = document.getElementById('navDrawer');
  const drawerPanel = navDrawer.querySelector('.drawer-panel');
  const drawerLinks = navDrawer.querySelectorAll('.drawer-link');

  let isDrawerOpen = false;

  const drawerTl = gsap.timeline({
    paused: true,
    onStart: () => {
      navDrawer.classList.add('is-open');
      navDrawer.setAttribute('aria-hidden', 'false');
      menuToggle.setAttribute('aria-expanded', 'true');
    },
    onReverseComplete: () => {
      navDrawer.classList.remove('is-open');
      navDrawer.setAttribute('aria-hidden', 'true');
      menuToggle.setAttribute('aria-expanded', 'false');
    }
  });

  drawerTl
    .to(drawerBackdrop, {
      opacity: 1,
      duration: 0.35,
      ease: 'power2.out'
    })
    .to(
      drawerPanel,
      {
        x: '0%',
        duration: 0.55,
        ease: 'power4.out'
      },
      '-=0.25'
    )
    .from(
      drawerLinks,
      {
        x: 28,
        opacity: 0,
        duration: 0.45,
        stagger: 0.05,
        ease: 'power3.out'
      },
      '-=0.3'
    );

  function openDrawer() {
    if (isDrawerOpen) return;
    isDrawerOpen = true;
    drawerTl.play();
  }

  function closeDrawer() {
    if (!isDrawerOpen) return;
    isDrawerOpen = false;
    drawerTl.reverse();
  }

  menuToggle.addEventListener('click', openDrawer);
  drawerClose.addEventListener('click', closeDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDrawerOpen) {
      closeDrawer();
    }
  });

  /* ------------------------------------------------------------------------
     6. Central Link Configuration Provision
     Update URLs here later to wire the hamburger menu links.
     ------------------------------------------------------------------------ */
  const RESEARCH_ROUTES = {
    'interior-design': 'pages/sweet-home.html',
    'weapons': '#',
    'agriculture': '#',
    'future-acquisitions': '#',
    'health-wealth': '#',
    'extraordinary-moments': '#',
    'bike-car': '#'
  };

  drawerLinks.forEach((anchor) => {
    const key = anchor.getAttribute('data-route');
    if (RESEARCH_ROUTES[key]) {
      anchor.setAttribute('href', RESEARCH_ROUTES[key]);
    }
  });
});