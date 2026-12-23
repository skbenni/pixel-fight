'use strict';
(function () {
  // =====================================================================
  // Basics
  // =====================================================================
  const W = 320, H = 180, GROUND = 152, GRAV = 700, DT = 1 / 60;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const SPR = window.SPRITES || {};
  const SND = window.SFX || null;
  const sfx = (n) => { try { SND && SND.play(n); } catch (e) { /* sound is optional */ } };
  const music = (n) => { try { SND && SND.music(n); } catch (e) { /* optional */ } };
  const isMuted = () => { try { return !!(SND && SND.isMuted()); } catch (e) { return false; } };

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const inRect = (p, r) => p && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  // =====================================================================
  // Saving: only with consent, in cookies. On file:// the browser allows
  // no cookies, so localStorage is used instead (with the same consent).
  // =====================================================================
  const Save = (function () {
    const DATA = 'pf_save', CONSENT = 'pf_consent', AGE = 60 * 60 * 24 * 365;
    const cookieWorks = (function () {
      try {
        document.cookie = 'pf_t=1; max-age=60; path=/; SameSite=Lax';
        const ok = document.cookie.indexOf('pf_t=1') >= 0;
        document.cookie = 'pf_t=; max-age=0; path=/';
        return ok;
      } catch (e) { return false; }
    })();
    const getCookie = (n) => {
      const m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    };
    const setCookie = (n, v, age) => { document.cookie = n + '=' + encodeURIComponent(v) + '; max-age=' + age + '; path=/; SameSite=Lax'; };
    const raw = {
      get(n) { try { return cookieWorks ? getCookie(n) : localStorage.getItem(n); } catch (e) { return null; } },
      set(n, v) { try { if (cookieWorks) setCookie(n, v, AGE); else localStorage.setItem(n, v); } catch (e) { /* full/blocked */ } },
      del(n) { try { if (cookieWorks) setCookie(n, '', 0); else localStorage.removeItem(n); } catch (e) { /* ignore */ } },
    };
    // Collect and remove entries of older versions (stored without consent)
    const legacy = {};
    try {
      for (const k of ['pf_lang', 'pf_highscore', 'pf_tut', 'pf_touch', 'pf_muted']) {
        const v = localStorage.getItem(k);
        if (v !== null) legacy[k] = v;
        localStorage.removeItem(k);
      }
    } catch (e) { /* no localStorage */ }
    const pack = (json) => { try { return 'b' + btoa(unescape(encodeURIComponent(json))); } catch (e) { return json; } };
    const unpack = (v) => { if (!v) return '{}'; if (v[0] !== 'b') return v; try { return decodeURIComponent(escape(atob(v.slice(1)))); } catch (e) { return '{}'; } };
    let consent = raw.get(CONSENT) === '1' ? true : null;
    const data = {};
    const load = () => {
      try {
        const parsed = JSON.parse(unpack(raw.get(DATA)));
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (e) { return {}; /* broken save: start fresh */ }
    };
    if (consent) Object.assign(data, load());
    return {
      where: cookieWorks ? 'cookie' : 'local',
      legacy,
      get consent() { return consent; },
      get(k, d) { return data[k] !== undefined ? data[k] : d; },
      // take over what another tab has saved meanwhile, change only this key
      set(k, v) { if (consent) Object.assign(data, load()); data[k] = v; this.flush(); },
      del(k) { if (consent) Object.assign(data, load()); delete data[k]; this.flush(); },
      flush() {
        if (!consent) return;
        const v = pack(JSON.stringify(data));
        if (cookieWorks && v.length > 3900) console.warn('Save data close to cookie limit:', v.length);
        raw.set(DATA, v);
      },
      setConsent(v, current) {
        consent = v ? true : false;
        if (v) { Object.assign(data, current || {}); raw.set(CONSENT, '1'); this.flush(); }
        else { for (const k in data) delete data[k]; raw.del(CONSENT); raw.del(DATA); }
      },
    };
  })();

  // =====================================================================
  // Device detection
  // =====================================================================
  const DEVICE = (function () {
    const ua = navigator.userAgent || '';
    const pts = navigator.maxTouchPoints || 0;
    const mm = (q) => window.matchMedia && window.matchMedia(q).matches;
    const iPadOS = /Macintosh/.test(ua) && pts > 1; // iPads report themselves as Mac
    const touch = mm('(pointer: coarse)') || iPadOS || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (pts > 0 && !mm('(pointer: fine)'));
    const shortSide = Math.min(window.screen.width, window.screen.height);
    let kind = 'desktop';
    if (touch) kind = iPadOS || /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || shortSide >= 600 ? 'tablet' : 'phone';
    return { touch, kind };
  })();
  let touchUI = Save.get('touch', DEVICE.touch);
  const settings = {
    mus: Save.get('mus', 8), sfx: Save.get('sfx', 8), shake: Save.get('shake', true), muted: Save.get('muted', false),
  };
  function applyAudio() {
    try {
      if (!SND) return;
      if (SND.setMusicVolume) SND.setMusicVolume(settings.mus / 10);
      if (SND.setSfxVolume) SND.setSfxVolume(settings.sfx / 10);
      SND.setMuted(settings.muted);
    } catch (e) { /* optional */ }
  }
  const shop = {
    coins: Math.max(0, Math.floor(+Save.get('coins', 0) || 0)),
    owned: new Set(String(Save.get('owned', '')).split(',').filter(Boolean)),
    equip: Object.assign({}, Save.get('equip', {})),
  };
  function saveShop() { Save.set('coins', shop.coins); Save.set('owned', [...shop.owned].join(',')); Save.set('equip', shop.equip); }
  // All current settings (for the moment consent is given)
  const snapshot = () => ({ lang, touch: touchUI, mus: settings.mus, sfx: settings.sfx, shake: settings.shake, muted: settings.muted, hi: G.hi, tut: G.tutDone, coins: shop.coins, owned: [...shop.owned].join(','), equip: shop.equip });
  document.body.classList.add('dev-' + DEVICE.kind);
  function applyTouchUI() {
    document.body.classList.toggle('touchui', touchUI);
    resize();
  }

  function resize() {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    const scale = !touchUI && s >= 2 ? Math.floor(s) : Math.max(0.5, s);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  // =====================================================================
  // Language
  // =====================================================================
  const STR = {
    de: {
      sub: 'EIN ARENA-KAMPF', best: 'BESTE', play: 'SPIELEN', tut: 'TUTORIAL', isnew: 'NEU!',
      lang: 'SPRACHE: DEUTSCH', input: 'STEUERUNG', mk: 'MAUS + TASTATUR', sound: 'TON', on: 'AN', off: 'AUS',
      full: 'VOLLBILD', device: 'GERÄT', dev_desktop: 'PC', dev_phone: 'HANDY', dev_tablet: 'TABLET',
      choose: 'SPRACHE WÄHLEN', wave: 'WELLE', ready: 'MACH DICH BEREIT', bossfight: 'BOSSKAMPF!',
      clear: 'WELLE GESCHAFFT!', bonus: 'BONUS', pickT: 'WÄHLE EINE GABE',
      pickK: 'A/D WÄHLEN   KLICK ODER ENTER NEHMEN', pickT2: 'TIPPE AUF EINE KARTE',
      pause: 'PAUSE', resume: 'WEITER', tomenu: 'ZUM MENÜ', skiptut: 'ÜBERSPRINGEN',
      over: 'GEFALLEN', score: 'PUNKTE', kills: 'BESIEGT', rec: 'NEUER REKORD!', retry: 'NOCHMAL',
      ulti: 'ULTI', ultiReady: 'BEREIT!', combo: 'COMBO', parry: 'PARADE!', counter: 'KONTER!',
      blocked: 'GEBLOCKT', hp: 'LP', energy: 'ULTI', mute: 'TON AUS',
      keys: 'L-MAUS: SCHLAG  R-MAUS: BLOCK  E: DASH  Q: ULTI  LEER: SPRUNG  ESC: PAUSE',
      menuNav: 'W/S ODER MAUS - ENTER ODER KLICK',
      tut_move: 'LAUFE MIT {0}', tut_jump: 'SPRINGE MIT {0} (2X)',
      tut_attack: 'GEH ZUR PUPPE UND SCHLAGE SIE MIT {0} (3X)',
      tut_combo: 'SCHLAGE 3X SCHNELL HINTEREINANDER - DER 3. HIEB IST EIN SCHWERER HIEB',
      tut_block: 'DIE PUPPE SCHLÄGT ZURÜCK! HALTE {0} ZUM BLOCKEN (2X)',
      tut_block2: 'TIPP: BLOCK IM LETZTEN MOMENT = PARADE, DER GEGNER TAUMELT',
      tut_dash: 'WEICHE MIT {0} AUS - DABEI BIST DU KURZ UNVERWUNDBAR (2X)',
      tut_ulti: 'DEINE ULTI-LEISTE UNTEN IST VOLL! LÖSE SIE MIT {0} AUS',
      tut_ulti2: 'SIE LÄDT SICH DURCH TREFFER UND PARADEN WIEDER AUF',
      tut_done: 'TUTORIAL GESCHAFFT!', tut_done2: 'AUF IN DIE ARENA...',
      tut_skipK: 'ESC: ÜBERSPRINGEN', tut_skipT: 'II: ÜBERSPRINGEN', ok: 'GUT!',
      rotate: 'BITTE GERÄT QUER HALTEN',
      cont: 'WEITERSPIELEN', newgame: 'NEUES SPIEL', settings: 'EINSTELLUNGEN', back: 'ZURÜCK',
      s_lang: 'SPRACHE', s_music: 'MUSIK', s_sfx: 'EFFEKTE', s_shake: 'BILDSCHIRMWACKELN', s_save: 'SPEICHERN',
      s_delete: 'FORTSCHRITT LÖSCHEN', s_hint: 'W/S WÄHLEN   A/D ÄNDERN   ESC ZURÜCK', s_hintT: 'TIPPE AUF EINE ZEILE ODER DIE PFEILE',
      yes: 'JA', no: 'NEIN', c_title: 'SPIELSTAND SPEICHERN?',
      c_text: 'DARF PIXEL FIGHTER DEINEN FORTSCHRITT, DEINEN REKORD UND DEINE EINSTELLUNGEN IN COOKIES AUF DIESEM GERÄT SPEICHERN? ES WERDEN KEINE DATEN WEITERGEGEBEN.',
      c_note: 'DU KANNST DAS JEDERZEIT IN DEN EINSTELLUNGEN ÄNDERN.', c_yes: 'JA, SPEICHERN', c_no: 'NEIN, DANKE',
      shop: 'SHOP', tab_packs: 'PAKETE', tab_knight: 'RITTER', tab_enemies: 'GEGNER', tab_bosses: 'BOSSE',
      buy: 'KAUFEN', buyPack: 'PAKET', equip: 'ANLEGEN', unequip: 'ABLEGEN', equipAll: 'ALLE ANLEGEN',
      active: 'AKTIV', owned: 'GEKAUFT', equipped: 'AUSGERÜSTET', original: 'ORIGINAL', pack: 'SKIN-PAKET', discount: '40% RABATT',
      ownedOf: '{0}/{1} GEKAUFT', buyAsk: '{0} FÜR {1} MÜNZEN KAUFEN?', packAsk: '{0}: {1} SKINS FÜR {2} MÜNZEN KAUFEN?',
      noMoney: 'ZU WENIG MÜNZEN', bought: 'GEKAUFT!', noSave: 'SPEICHERN AUS - KÄUFE GEHEN VERLOREN',
      shopHint: 'PFEILE WÄHLEN  ENTER KAUFEN  Q/E REITER  ESC ZURÜCK', shopHintT: 'TIPPE AUF EINEN SKIN',
      reroll: 'NEU WÜRFELN', coins: 'MÜNZEN',
      tn: { knight: 'RITTER', slime: 'SCHLEIM', bat: 'FLEDERMAUS', skeleton: 'SKELETT', orc: 'ORK', spider: 'SPINNE', ghost: 'GEIST', archer: 'BOGENSCHÜTZE', mage: 'MAGIER', golem: 'GOLEM', scorpion: 'SKORPION', mummy: 'MUMIE', toad: 'KRÖTE', shroom: 'GIFTPILZ', harpy: 'HARPYIE', duelist: 'DUELLANT' },
      tapSound: 'TIPPEN FÜR TON', clickSound: 'KLICK ODER TASTE FÜR TON',
      saved: 'GESPEICHERT', saveOn: 'SPEICHERN: AN', saveOff: 'SPEICHERN: AUS', record: 'REKORD',
      overwrite: 'DEIN SPIELSTAND (WELLE {0}) WIRD ÜBERSCHRIEBEN. NEUES SPIEL STARTEN?',
      delAsk: 'FORTSCHRITT, REKORD, MÜNZEN UND ALLE GEKAUFTEN SKINS WIRKLICH LÖSCHEN?',
      saveOffAsk: 'SPEICHERN AUSSCHALTEN? ALLE GESPEICHERTEN DATEN WERDEN GELÖSCHT.', deleted: 'GELÖSCHT', sure: 'BIST DU SICHER?',
      t_hit: 'SCHLAG', t_block: 'BLOCK', t_dash: 'DASH', t_ulti: 'ULTI', t_jump: 'SPRUNG',
      themes: ['DER DUNKELWALD', 'DIE GRUFT', 'DAS INFERNO', 'DIE FROSTGIPFEL', 'DIE GLUTWÜSTE', 'DER GIFTSUMPF', 'DIE STURMFESTUNG'],
      mod_swarm: 'SCHWARM!', mod_elite: 'ELITE-WELLE!', mod_ambush: 'HINTERHALT!',
      ctlK: { move: 'A UND D', jump: 'DER LEERTASTE', attack: 'DER LINKEN MAUSTASTE', block: 'DIE RECHTE MAUSTASTE', dash: 'E', ulti: 'Q' },
      ctlT: { move: 'DEN PFEIL-KNÖPFEN', jump: 'DEM SPRUNG-KNOPF', attack: 'DEM SCHLAG-KNOPF', block: 'DEN BLOCK-KNOPF', dash: 'DEM DASH-KNOPF', ulti: 'DEM ULTI-KNOPF' },
    },
    en: {
      sub: 'AN ARENA BRAWLER', best: 'BEST', play: 'PLAY', tut: 'TUTORIAL', isnew: 'NEW!',
      lang: 'LANGUAGE: ENGLISH', input: 'CONTROLS', mk: 'MOUSE + KEYBOARD', sound: 'SOUND', on: 'ON', off: 'OFF',
      full: 'FULLSCREEN', device: 'DEVICE', dev_desktop: 'PC', dev_phone: 'PHONE', dev_tablet: 'TABLET',
      choose: 'CHOOSE LANGUAGE', wave: 'WAVE', ready: 'GET READY', bossfight: 'BOSS FIGHT!',
      clear: 'WAVE CLEARED!', bonus: 'BONUS', pickT: 'CHOOSE A BLESSING',
      pickK: 'A/D SELECT   CLICK OR ENTER TO TAKE', pickT2: 'TAP A CARD',
      pause: 'PAUSED', resume: 'RESUME', tomenu: 'MAIN MENU', skiptut: 'SKIP TUTORIAL',
      over: 'DEFEATED', score: 'SCORE', kills: 'KILLS', rec: 'NEW RECORD!', retry: 'RETRY',
      ulti: 'ULTI', ultiReady: 'READY!', combo: 'COMBO', parry: 'PARRY!', counter: 'COUNTER!',
      blocked: 'BLOCKED', hp: 'HP', energy: 'ULTI', mute: 'SOUND OFF',
      keys: 'L-MOUSE: HIT  R-MOUSE: BLOCK  E: DASH  Q: ULTI  SPACE: JUMP  ESC: PAUSE',
      menuNav: 'W/S OR MOUSE - ENTER OR CLICK',
      tut_move: 'MOVE WITH {0}', tut_jump: 'JUMP WITH {0} (2X)',
      tut_attack: 'WALK TO THE DUMMY AND HIT IT WITH {0} (3X)',
      tut_combo: 'HIT 3X IN QUICK SUCCESSION - THE 3RD SWING IS A HEAVY BLOW',
      tut_block: 'THE DUMMY STRIKES BACK! HOLD {0} TO BLOCK (2X)',
      tut_block2: 'TIP: BLOCK AT THE LAST MOMENT = PARRY, THE ENEMY STAGGERS',
      tut_dash: 'DODGE WITH {0} - YOU ARE BRIEFLY INVULNERABLE (2X)',
      tut_ulti: 'YOUR ULTI BAR BELOW IS FULL! UNLEASH IT WITH {0}',
      tut_ulti2: 'IT RECHARGES WHEN YOU HIT AND PARRY',
      tut_done: 'TUTORIAL COMPLETE!', tut_done2: 'ON TO THE ARENA...',
      tut_skipK: 'ESC: SKIP', tut_skipT: 'II: SKIP', ok: 'GOOD!',
      rotate: 'PLEASE TURN YOUR DEVICE SIDEWAYS',
      cont: 'CONTINUE', newgame: 'NEW GAME', settings: 'SETTINGS', back: 'BACK',
      s_lang: 'LANGUAGE', s_music: 'MUSIC', s_sfx: 'EFFECTS', s_shake: 'SCREEN SHAKE', s_save: 'SAVING',
      s_delete: 'DELETE PROGRESS', s_hint: 'W/S SELECT   A/D CHANGE   ESC BACK', s_hintT: 'TAP A ROW OR THE ARROWS',
      yes: 'YES', no: 'NO', c_title: 'SAVE YOUR PROGRESS?',
      c_text: 'MAY PIXEL FIGHTER STORE YOUR PROGRESS, HIGH SCORE AND SETTINGS IN COOKIES ON THIS DEVICE? NO DATA IS SHARED.',
      c_note: 'YOU CAN CHANGE THIS ANYTIME IN THE SETTINGS.', c_yes: 'YES, SAVE', c_no: 'NO, THANKS',
      shop: 'SHOP', tab_packs: 'PACKS', tab_knight: 'KNIGHT', tab_enemies: 'ENEMIES', tab_bosses: 'BOSSES',
      buy: 'BUY', buyPack: 'PACK', equip: 'EQUIP', unequip: 'UNEQUIP', equipAll: 'EQUIP ALL',
      active: 'ACTIVE', owned: 'OWNED', equipped: 'EQUIPPED', original: 'ORIGINAL', pack: 'SKIN PACK', discount: '40% OFF',
      ownedOf: '{0}/{1} OWNED', buyAsk: 'BUY {0} FOR {1} COINS?', packAsk: '{0}: BUY {1} SKINS FOR {2} COINS?',
      noMoney: 'NOT ENOUGH COINS', bought: 'PURCHASED!', noSave: 'SAVING OFF - PURCHASES WILL BE LOST',
      shopHint: 'ARROWS SELECT  ENTER BUY  Q/E TABS  ESC BACK', shopHintT: 'TAP A SKIN',
      reroll: 'REROLL', coins: 'COINS',
      tn: { knight: 'KNIGHT', slime: 'SLIME', bat: 'BAT', skeleton: 'SKELETON', orc: 'ORC', spider: 'SPIDER', ghost: 'GHOST', archer: 'ARCHER', mage: 'MAGE', golem: 'GOLEM', scorpion: 'SCORPION', mummy: 'MUMMY', toad: 'TOAD', shroom: 'SHROOM', harpy: 'HARPY', duelist: 'DUELIST' },
      tapSound: 'TAP FOR SOUND', clickSound: 'CLICK OR PRESS A KEY FOR SOUND',
      saved: 'SAVED', saveOn: 'SAVING: ON', saveOff: 'SAVING: OFF', record: 'RECORD',
      overwrite: 'YOUR SAVE (WAVE {0}) WILL BE OVERWRITTEN. START A NEW GAME?',
      delAsk: 'REALLY DELETE PROGRESS, HIGH SCORE, COINS AND ALL PURCHASED SKINS?',
      saveOffAsk: 'TURN OFF SAVING? ALL SAVED DATA WILL BE DELETED.', deleted: 'DELETED', sure: 'ARE YOU SURE?',
      t_hit: 'HIT', t_block: 'BLOCK', t_dash: 'DASH', t_ulti: 'ULTI', t_jump: 'JUMP',
      themes: ['THE DARK FOREST', 'THE CRYPT', 'THE INFERNO', 'THE FROST PEAKS', 'THE SCORCHED DESERT', 'THE TOXIC BOG', 'THE STORM KEEP'],
      mod_swarm: 'SWARM!', mod_elite: 'ELITE WAVE!', mod_ambush: 'AMBUSH!',
      ctlK: { move: 'A AND D', jump: 'SPACE', attack: 'THE LEFT MOUSE BUTTON', block: 'THE RIGHT MOUSE BUTTON', dash: 'E', ulti: 'Q' },
      ctlT: { move: 'THE ARROW BUTTONS', jump: 'THE JUMP BUTTON', attack: 'THE HIT BUTTON', block: 'THE BLOCK BUTTON', dash: 'THE DASH BUTTON', ulti: 'THE ULTI BUTTON' },
    },
  };
  let lang = Save.get('lang', null);
  // Until a language is chosen: German for German browsers, English for everyone else
  const autoLang = /^de/i.test(navigator.language || '') ? 'de' : 'en';
  const LI = () => ((lang || autoLang) === 'en' ? 1 : 0);
  function t(key, ...args) {
    const s = (STR[lang] || STR[autoLang])[key];
    if (typeof s !== 'string') return s === undefined ? key : s;
    return s.replace(/\{(\d)\}/g, (_, i) => args[i]);
  }
  const ctl = (a) => t(touchUI ? 'ctlT' : 'ctlK')[a];
  function applyDomLang() {
    document.documentElement.lang = lang || autoLang;
    const set = (k, s) => { const b = document.querySelector(`[data-k="${k}"]`); if (b) b.textContent = s; };
    set('T_attack', t('t_hit')); set('T_block', t('t_block')); set('T_dash', t('t_dash'));
    set('T_special', t('t_ulti')); set('T_jump', t('t_jump'));
    const r = document.getElementById('rotateText');
    if (r) r.textContent = t('rotate');
  }

  // =====================================================================
  // Bake sprites
  // =====================================================================
  function hexToRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return isNaN(n) ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function variant(src, w, h, flip, white) {
    const o = document.createElement('canvas');
    o.width = w; o.height = h;
    const g = o.getContext('2d');
    if (flip) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(src, 0, 0);
    if (white) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
    }
    return o;
  }
  const sprites = {};
  // override: optional palette override (skins)
  function bakeSprite(def, override) {
    const pal = {};
    for (const k in def.palette) pal[k] = hexToRgb(def.palette[k]);
    if (override) for (const k in override) { const c = hexToRgb(override[k]); if (c) pal[k] = c; }
    const out = { w: def.w, h: def.h, anims: {} };
      for (const an in def.anims) {
        out.anims[an] = def.anims[an].map((rows) => {
          const c = document.createElement('canvas');
          c.width = def.w; c.height = def.h;
          const g = c.getContext('2d');
          const img = g.createImageData(def.w, def.h);
          for (let y = 0; y < def.h; y++) {
            const row = rows[y] || '';
            for (let x = 0; x < def.w; x++) {
              const col = pal[row[x]];
              if (!col) continue;
              const i = (y * def.w + x) * 4;
              img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
            }
          }
          g.putImageData(img, 0, 0);
          return [c, variant(c, def.w, def.h, true, false), variant(c, def.w, def.h, false, true), variant(c, def.w, def.h, true, true)];
        });
      }
    return out;
  }
  for (const name in SPR) {
    try { sprites[name] = bakeSprite(SPR[name]); } catch (e) { console.warn('Broken sprite:', name, e); }
  }

  // ---------- Skins (palette swaps from skins.js) ----------
  const SK = window.SKINS && Array.isArray(window.SKINS.skins) ? window.SKINS : { packs: [], skins: [] };
  const SKINS = SK.skins.filter((s) => s && s.id && SPR[s.target] && s.palette && Array.isArray(s.name));
  const SKIN = {};
  for (const s of SKINS) SKIN[s.id] = s;
  const PACKS = (SK.packs || []).filter((p) => p && p.id && SKINS.some((s) => s.pack === p.id));
  function skinSprite(target, id) {
    const key = target + '@' + id;
    if (sprites[key]) return key;
    const s = SKIN[id];
    if (!s || s.target !== target) return target;
    try { sprites[key] = bakeSprite(SPR[target], s.palette); return key; } catch (e) { return target; }
  }
  // Which sprite is drawn for a target (equipped skin or original)
  const look = (target) => { const id = shop.equip[target]; return id && shop.owned.has(id) ? skinSprite(target, id) : target; };
  const AURA = {
    fire: ['#ef7d57', '#ffcd75'], ice: ['#73eff7', '#f4f4f4'], toxic: ['#a7f070', '#38b764'], shadow: ['#5d275d', '#b55088'],
    gold: ['#ffcd75', '#f4f4f4'], blood: ['#b13e53', '#ef7d57'], spirit: ['#73eff7', '#a7f070'], candy: ['#f4b4d0', '#73eff7'],
  };
  const auraOf = (target) => { const id = shop.equip[target]; return id && shop.owned.has(id) && SKIN[id] ? AURA[SKIN[id].pack] || null : null; };
  function animLen(name, anim) {
    const s = sprites[name];
    const fr = s && (s.anims[anim] || s.anims.idle);
    return fr ? fr.length : 1;
  }
  const hasAnim = (name, anim) => !!(sprites[name] && sprites[name].anims[anim]);
  // x = center, y = feet
  function drawSpr(name, anim, idx, x, y, flip, white, alpha) {
    const s = sprites[name];
    const fr = s && (s.anims[anim] || s.anims.idle || Object.values(s.anims)[0]);
    if (alpha !== undefined) ctx.globalAlpha = clamp(alpha, 0, 1);
    if (!fr || !fr.length) {
      ctx.fillStyle = white ? '#fff' : '#ef7d57';
      ctx.fillRect(Math.round(x - 6), Math.round(y - 14), 12, 14);
    } else {
      const f = fr[((Math.floor(idx) % fr.length) + fr.length) % fr.length];
      ctx.drawImage(f[(flip ? 1 : 0) + (white ? 2 : 0)], Math.round(x - s.w / 2), Math.round(y - s.h));
    }
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // 3x5 pixel font (with German umlauts)
  // =====================================================================
  const FONT = {
    A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
    E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
    I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
    M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
    Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
    U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
    Y: '101101010010010', Z: '111001010100111',
    'Ä': '101000111101101', 'Ö': '101000111101111', 'Ü': '101000101101111',
    0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
    4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
    8: '111101111101111', 9: '111101111001110',
    '.': '000000000000010', '!': '010010010000010', ':': '000010000010000', '-': '000000111000000',
    '+': '000010111010000', '/': '001001010100100', '?': '110001010000010', ',': '000000000010100',
    '(': '010100100100010', ')': '010001001001010', "'": '010010000000000', '%': '101001010100101',
    '=': '000111000111000', '[': '110100100100110', ']': '011001001001011', '<': '001010100010001',
    '>': '100010001010100', ' ': '000000000000000',
  };
  const textW = (s, sc) => String(s).length * 4 * sc - sc;
  function rawText(s, x, y, sc, col) {
    ctx.fillStyle = col;
    for (let i = 0; i < s.length; i++) {
      const g = FONT[s[i]];
      if (!g) continue;
      for (let p = 0; p < 15; p++) {
        if (g[p] === '1') ctx.fillRect(x + i * 4 * sc + (p % 3) * sc, y + ((p / 3) | 0) * sc, sc, sc);
      }
    }
  }
  function text(s, x, y, sc = 1, col = '#f4f4f4', align = 'left', shadow = '#1a1c2c') {
    s = String(s).toUpperCase();
    const w = textW(s, sc);
    if (align === 'center') x -= w / 2;
    else if (align === 'right') x -= w;
    x = Math.round(x); y = Math.round(y);
    if (shadow) rawText(s, x + sc, y + sc, sc, shadow);
    rawText(s, x, y, sc, col);
  }
  function wrap(s, max) {
    const out = [];
    let line = '';
    for (const w of String(s).split(' ')) {
      if ((line + ' ' + w).trim().length > max) { if (line) out.push(line); line = w; } else line = (line + ' ' + w).trim();
    }
    if (line) out.push(line);
    return out;
  }

  // =====================================================================
  // Input
  // =====================================================================
  const BIND = {
    left: ['ArrowLeft', 'KeyA', 'T_left'],
    right: ['ArrowRight', 'KeyD', 'T_right'],
    up: ['ArrowUp', 'KeyW'],
    down: ['ArrowDown', 'KeyS'],
    jump: ['Space', 'KeyW', 'ArrowUp', 'T_jump'],
    attack: ['M0', 'KeyJ', 'T_attack'],
    block: ['M2', 'KeyK', 'T_block'],
    dash: ['KeyE', 'ShiftLeft', 'ShiftRight', 'T_dash'],
    special: ['KeyQ', 'T_special'],
    pause: ['Escape', 'KeyP', 'T_pause'],
    confirm: ['Enter', 'NumpadEnter', 'Space'],
    mute: ['KeyM'],
    reroll: ['KeyR'],
    alt: ['KeyX'],
    one: ['Digit1', 'Numpad1'], two: ['Digit2', 'Numpad2'], three: ['Digit3', 'Numpad3'],
  };
  const codeActions = {};
  for (const a in BIND) for (const c of BIND[a]) (codeActions[c] = codeActions[c] || []).push(a);
  const held = new Set();
  const pressed = {};
  const down = (a) => BIND[a].some((c) => held.has(c));
  let audioReady = false, audioInit = false, lastTouch = 0, mouseMoved = false;
  const audioOn = () => !SND || !SND.running || SND.running();
  // Browsers only allow audio after a user gesture: retry on every gesture until audio runs
  function wakeAudio() {
    if (audioReady && audioOn()) return;
    try { SND && SND.unlock(); } catch (e) { /* optional */ }
    if (!audioInit) { audioInit = true; applyAudio(); playStateMusic(); }
    audioReady = audioOn();
  }
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click']) window.addEventListener(ev, wakeAudio, { capture: true, passive: true });
  function keyDown(code) {
    wakeAudio();
    if (held.has(code)) return;
    held.add(code);
    for (const a of codeActions[code] || []) pressed[a] = true;
  }
  const keyUp = (code) => held.delete(code);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (codeActions[e.code]) e.preventDefault();
    if (!e.repeat) keyDown(e.code);
  });
  window.addEventListener('keyup', (e) => keyUp(e.code));
  // Mouse: left = attack, right = block (mousedown fires per button, even when both are held)
  window.addEventListener('mousedown', (e) => {
    if (Date.now() - lastTouch < 800) return; // ignore emulated mouse events after touch
    if (e.button === 0 || e.button === 2) { e.preventDefault(); keyDown('M' + e.button); }
  });
  window.addEventListener('mouseup', (e) => keyUp('M' + e.button));
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('touchstart', () => { lastTouch = Date.now(); }, { passive: true });
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  window.addEventListener('blur', () => { held.clear(); autoPause(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) autoPause();
    try { SND && SND.setHidden && SND.setHidden(document.hidden); } catch (e) { /* optional */ }
  });

  document.querySelectorAll('#touch button').forEach((b) => {
    const k = b.dataset.k;
    const on = (e) => { e.preventDefault(); lastTouch = Date.now(); try { b.setPointerCapture(e.pointerId); } catch (err) { /* optional */ } b.classList.add('on'); keyDown(k); };
    const off = (e) => { e.preventDefault(); b.classList.remove('on'); keyUp(k); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('lostpointercapture', off);
  });
  const toLogical = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  canvas.addEventListener('pointerdown', (e) => {
    wakeAudio();
    canvas.focus();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    G.click = toLogical(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    G.mouse = toLogical(e); mouseMoved = true;
  });

  // =====================================================================
  // Game data
  // =====================================================================
  const TYPES = {
    slime: { ai: 'ram', hp: 22, spd: 28, dmg: 8, range: 14, bw: 12, bh: 10, windup: 0.4, strike: 0.45, recover: 0.5, cd: 1.0, score: 10, kb: 1.2, lunge: [95, -130], color: '#38b764' },
    spider: { ai: 'ram', hp: 14, spd: 62, dmg: 7, range: 34, bw: 12, bh: 8, windup: 0.28, strike: 0.45, recover: 0.35, cd: 0.9, score: 15, kb: 1.4, lunge: [150, -150], color: '#5d275d' },
    bat: { ai: 'fly', hp: 14, spd: 50, dmg: 6, range: 16, bw: 10, bh: 9, windup: 0.35, strike: 0.4, recover: 0.5, cd: 1.3, score: 15, kb: 1.4, fly: true, color: '#b55088' },
    ghost: { ai: 'fly', hp: 26, spd: 36, dmg: 10, range: 16, bw: 10, bh: 12, windup: 0.5, strike: 0.5, recover: 0.6, cd: 1.6, score: 30, kb: 0.8, fly: true, ghost: true, color: '#73eff7' },
    skeleton: { ai: 'melee', hp: 38, spd: 36, dmg: 12, range: 20, bw: 10, bh: 20, windup: 0.42, strike: 0.12, recover: 0.45, cd: 0.9, score: 25, kb: 1, color: '#c2c3c7' },
    orc: { ai: 'melee', hp: 75, spd: 26, dmg: 20, range: 22, bw: 14, bh: 22, windup: 0.62, strike: 0.15, recover: 0.6, cd: 1.3, score: 40, kb: 0.5, poise: 3, color: '#257179' },
    golem: { ai: 'melee', poise: 3, hp: 120, spd: 18, dmg: 22, range: 24, bw: 20, bh: 28, windup: 0.8, strike: 0.15, recover: 0.8, cd: 1.8, score: 70, kb: 0.25, shield: true, slam: true, color: '#566c86' },
    archer: { ai: 'ranged', hp: 24, spd: 34, dmg: 9, range: 0, bw: 10, bh: 18, windup: 0.6, strike: 0.12, recover: 0.5, cd: 1.6, score: 30, kb: 1.1, band: [60, 120], color: '#a7f070' },
    mage: { ai: 'ranged', hp: 30, spd: 28, dmg: 12, range: 0, bw: 10, bh: 20, windup: 0.7, strike: 0.12, recover: 0.6, cd: 2.2, score: 45, kb: 1, band: [70, 130], teleport: true, color: '#b55088' },
    scorpion: { ai: 'burrow', hp: 30, spd: 40, dmg: 11, range: 18, bw: 14, bh: 10, windup: 0.35, strike: 0.25, recover: 0.5, cd: 1.1, score: 30, kb: 1, poise: 3, color: '#ffcd75' },
    mummy: { ai: 'melee', hp: 70, spd: 20, dmg: 16, range: 34, bw: 12, bh: 22, windup: 0.7, strike: 0.2, recover: 0.7, cd: 1.5, score: 45, kb: 0.4, poise: 3, color: '#c2c3c7' },
    toad: { ai: 'ram', hp: 34, spd: 30, dmg: 12, range: 60, bw: 14, bh: 12, windup: 0.45, strike: 0.7, recover: 0.6, cd: 1.4, score: 30, kb: 0.9, lunge: [170, -230], poise: 3, color: '#38b764' },
    shroom: { ai: 'lobber', hp: 40, spd: 22, dmg: 11, range: 0, bw: 10, bh: 20, windup: 0.8, strike: 0.2, recover: 0.6, cd: 2.4, score: 40, kb: 0.3, color: '#b55088' },
    harpy: { ai: 'fly', hp: 28, spd: 60, dmg: 10, range: 16, bw: 12, bh: 14, windup: 0.4, strike: 0.45, recover: 0.5, cd: 1.4, score: 35, kb: 1.2, fly: true, feathers: true, color: '#ef7d57' },
    duelist: { ai: 'melee', hp: 80, spd: 34, dmg: 18, range: 22, bw: 12, bh: 22, windup: 0.4, strike: 0.14, recover: 0.45, cd: 1.0, score: 60, kb: 0.5, parry: 0.6, color: '#3b5dc9' },
    dummy: { ai: 'dummy', hp: 999, spd: 0, dmg: 4, range: 26, bw: 12, bh: 22, windup: 0.7, strike: 0.15, recover: 0.6, cd: 1.3, score: 0, kb: 0, color: '#ef7d57' },
    slimeking: { ai: 'slimeking', boss: true, hp: 380, spd: 42, dmg: 22, range: 30, bw: 30, bh: 24, windup: 0.55, strike: 2.5, recover: 0.7, cd: 2.2, score: 600, kb: 0.1, color: '#38b764', music: 'bossSlime', name: ['SCHLEIMKÖNIG', 'SLIME KING'], title: ['HERRSCHER DES MORASTS', 'RULER OF THE MIRE'] },
    lich: { ai: 'lich', boss: true, hp: 420, spd: 34, dmg: 18, range: 24, bw: 16, bh: 28, windup: 0.45, strike: 0.15, recover: 0.6, cd: 1.9, score: 800, kb: 0.1, fly: true, color: '#a7f070', music: 'bossLich', name: ['KNOCHENLICH', 'BONE LICH'], title: ['MEISTER DER GRUFT', 'MASTER OF THE CRYPT'] },
    boss: { ai: 'demon', boss: true, hp: 600, spd: 32, dmg: 24, range: 26, bw: 22, bh: 30, windup: 0.55, strike: 0.15, recover: 0.6, cd: 1.0, score: 1000, kb: 0.15, color: '#b13e53', music: 'boss', name: ['DÄMONENFÜRST', 'DEMON LORD'], title: ['HERR DES INFERNOS', 'LORD OF THE INFERNO'] },
    dragon: { ai: 'dragon', boss: true, hp: 800, spd: 70, dmg: 26, range: 0, bw: 34, bh: 24, windup: 0.5, strike: 0.9, recover: 1.2, cd: 2.0, score: 1500, kb: 0.1, fly: true, color: '#73eff7', music: 'bossDragon', name: ['FROSTDRACHE', 'FROST WYRM'], title: ['DER LETZTE STURM', 'THE FINAL STORM'] },
    sandworm: { ai: 'worm', boss: true, hp: 460, spd: 80, dmg: 24, range: 30, bw: 30, bh: 40, windup: 0.7, strike: 0.5, recover: 1.6, cd: 1.6, score: 900, kb: 0.1, color: '#ffcd75', music: 'bossWorm', name: ['SANDWURM', 'SAND WORM'], title: ['SCHRECKEN DER DÜNEN', 'TERROR OF THE DUNES'] },
    toadking: { ai: 'toad', boss: true, hp: 540, spd: 40, dmg: 22, range: 110, bw: 30, bh: 28, windup: 0.55, strike: 0.5, recover: 0.7, cd: 1.6, score: 1100, kb: 0.1, color: '#38b764', music: 'bossToad', name: ['KRÖTENKÖNIG', 'TOAD KING'], title: ['FÜRST DES SUMPFES', 'LORD OF THE BOG'] },
    stormknight: { ai: 'storm', boss: true, hp: 640, spd: 46, dmg: 24, range: 34, bw: 16, bh: 28, windup: 0.45, strike: 0.18, recover: 0.55, cd: 1.2, score: 1400, kb: 0.1, parry: 0.35, color: '#73eff7', music: 'bossStorm', name: ['STURMRITTER', 'STORM KNIGHT'], title: ['HÜTER DER FESTUNG', 'WARDEN OF THE KEEP'] },
  };
  const PROJ = {
    fireball: { w: 8, h: 8, ref: true, col: '#ef7d57' },
    arrow: { w: 8, h: 4, ref: true, col: '#c2c3c7' },
    orb: { w: 8, h: 8, ref: true, col: '#b55088' },
    soulfire: { w: 8, h: 8, ref: true, col: '#a7f070' },
    iceshard: { w: 6, h: 6, ref: true, col: '#73eff7' },
    shockwave: { w: 14, h: 8, ref: false, col: '#ffcd75' },
    spore: { w: 8, h: 8, ref: true, col: '#b55088' },
    feather: { w: 8, h: 4, ref: true, col: '#ef7d57' },
    sandball: { w: 8, h: 8, ref: true, col: '#ffcd75' },
    bolt: { w: 10, h: 44, ref: false, col: '#73eff7' },
  };
  const THEMES = [
    {
      music: 'battle', boss: 'slimeking', ground: 'ground', fill: ['#38b764', '#5d3a28'], moon: '#f4f4f4', stars: true, mountains: true, pillars: true,
      sky: ['#1a1c2c', '#211f3a', '#29244a', '#332a58', '#3e3166', '#4b3873'],
      props: [['tree', [14, 62, 104, 214, 258, 306]]],
      pool: [['slime', 1, 1], ['bat', 1, 2], ['spider', 1, 2], ['skeleton', 2, 3], ['archer', 2, 3]],
    },
    {
      music: 'crypt', boss: 'lich', ground: 'ground_crypt', fill: ['#566c86', '#333c57'], moon: '#a7f070', stars: true, mountains: false, pillars: true,
      sky: ['#0f1614', '#14201c', '#1a2a24', '#20332b', '#263d33', '#2d473a'],
      props: [['deadtree', [18, 104, 226, 304]], ['grave', [70, 136, 166, 196, 258]]],
      pool: [['skeleton', 2, 1], ['ghost', 2, 1], ['bat', 1, 1], ['archer', 2, 2], ['spider', 1, 1], ['mage', 3, 3]],
    },
    {
      music: 'inferno', boss: 'boss', ground: 'ground_lava', fill: ['#ef7d57', '#2b1a1a'], moon: null, stars: false, mountains: true, pillars: false, embers: true,
      tint: 'rgba(160,30,20,0.35)', sky: ['#1a0b0f', '#2b0f14', '#3f141a', '#5a1a1f', '#7a2420', '#9a3420'],
      props: [['lavarock', [22, 84, 236, 298]]],
      pool: [['orc', 3, 1], ['slime', 1, 1], ['archer', 2, 1], ['bat', 1, 1], ['mage', 3, 2], ['golem', 4, 3]],
    },
    {
      music: 'frost', boss: 'dragon', ground: 'ground_snow', fill: ['#f4f4f4', '#41506b'], moon: '#f4f4f4', stars: true, mountains: true, pillars: false, snow: true,
      sky: ['#16203a', '#1d2c4f', '#263a63', '#304a78', '#3b5c8c', '#4a6fa0'],
      props: [['pine', [14, 62, 110, 210, 262, 306]]],
      pool: [['golem', 4, 1], ['ghost', 2, 1], ['orc', 3, 1], ['archer', 2, 1], ['spider', 1, 1], ['skeleton', 2, 1], ['mage', 3, 2], ['duelist', 4, 3]],
    },
    {
      music: 'desert', boss: 'sandworm', ground: 'ground_sand', fill: ['#ffcd75', '#a46422'], moon: null, stars: false, mountains: true, pillars: false, sand: true,
      tint: 'rgba(200,120,40,0.16)', sky: ['#2b1a2e', '#3d2238', '#5a2d3c', '#7a3a3c', '#9a4d3a', '#b8663a'],
      props: [['ruin', [28, 272]], ['cactus', [84, 124, 198, 236, 304]]],
      pool: [['scorpion', 2, 1], ['spider', 1, 1], ['slime', 1, 1], ['mummy', 3, 2], ['archer', 2, 2], ['bat', 1, 1]],
    },
    {
      music: 'swamp', boss: 'toadking', ground: 'ground_swamp', fill: ['#38b764', '#1e3a35'], moon: '#a7f070', stars: true, mountains: false, pillars: false, spores: true,
      tint: 'rgba(40,120,60,0.12)', sky: ['#0d1a14', '#12221a', '#172b20', '#1d3426', '#233e2c', '#2a4832'],
      props: [['bigshroom', [20, 112, 300]], ['reeds', [60, 150, 180, 240, 270]]],
      pool: [['toad', 2, 1], ['shroom', 3, 1], ['slime', 1, 1], ['ghost', 2, 2], ['spider', 1, 1], ['mummy', 3, 3]],
    },
    {
      music: 'storm', boss: 'stormknight', ground: 'ground_castle', fill: ['#94b0c2', '#333c57'], moon: '#566c86', stars: false, mountains: false, pillars: true, rain: true,
      sky: ['#0e1020', '#141834', '#1a2044', '#212a55', '#283466', '#303f78'],
      props: [['spire', [22, 298]], ['banner', [92, 150, 172, 230]]],
      pool: [['harpy', 2, 1], ['skeleton', 2, 1], ['duelist', 4, 1], ['archer', 2, 2], ['mage', 3, 2], ['golem', 4, 3]],
    },
  ];
  // World order: Forest, Desert, Crypt, Swamp, Inferno, Storm Keep, Frost; 4 waves each (wave 4 = boss)
  const WORLDS = [0, 4, 1, 5, 2, 6, 3], WAVES_PER_WORLD = 4;
  const themeOf = (n) => WORLDS[(Math.ceil(n / WAVES_PER_WORLD) - 1) % WORLDS.length];
  const loopOf = (n) => Math.floor((n - 1) / (WAVES_PER_WORLD * WORLDS.length));
  const isBossWave = (n) => n % WAVES_PER_WORLD === 0;

  const UPGRADES = [
    { id: 'dmg', n: ['SCHARFE KLINGE', 'SHARP BLADE'], d: [['+25% SCHADEN'], ['+25% DAMAGE']], apply: (p) => { p.dmg *= 1.25; } },
    { id: 'hp', n: ['ZÄHIGKEIT', 'TOUGHNESS'], d: [['+25 MAX LP', '+25 LP'], ['+25 MAX HP', '+25 HP']], apply: (p) => { p.maxHp += 25; p.hp += 25; } },
    { id: 'spd', n: ['FLINKE FÜSSE', 'SWIFT FEET'], d: [['+15% TEMPO'], ['+15% SPEED']], apply: (p) => { p.spd *= 1.15; } },
    { id: 'vamp', n: ['BLUTKLINGE', 'BLOODBLADE'], d: [['+2 LP PRO', 'TREFFER'], ['+2 HP', 'PER HIT']], apply: (p) => { p.vamp += 2; } },
    { id: 'focus', n: ['FOKUS', 'FOCUS'], d: [['+40% ULTI-', 'LADUNG'], ['+40% ULTI', 'CHARGE']], apply: (p) => { p.eGain *= 1.4; } },
    { id: 'heal', n: ['HEILTRANK', 'HEALING DRAUGHT'], d: [['VOLLE HEILUNG'], ['FULL HEAL']], apply: (p) => { p.hp = p.maxHp; } },
    { id: 'shield', n: ['SCHILDMEISTER', 'SHIELD MASTER'], d: [['BLOCK HÄLT', 'MEHR AUS'], ['STRONGER BLOCK', 'LONGER PARRY']], apply: (p) => { p.blockMul *= 0.5; p.parryWin += 0.06; } },
    { id: 'reach', n: ['LANGE KLINGE', 'LONG BLADE'], d: [['+30% REICHWEITE'], ['+30% REACH']], apply: (p) => { p.reach *= 1.3; } },
    { id: 'djump', once: true, n: ['DOPPELSPRUNG', 'DOUBLE JUMP'], d: [['SPRINGE NOCH', 'EINMAL IN', 'DER LUFT'], ['JUMP AGAIN', 'IN MIDAIR']], apply: (p) => { p.maxJumps = 2; } },
    { id: 'dashblade', once: true, n: ['KLINGENSPRINT', 'BLADE DASH'], d: [['DASH VERLETZT', 'GEGNER'], ['DASH HURTS', 'ENEMIES']], apply: (p) => { p.dashBlade = true; } },
    { id: 'wrath', r: 1, n: ['ZORN', 'WRATH'], d: [['+40% ULTI-', 'SCHADEN'], ['+40% ULTI', 'DAMAGE']], apply: (p) => { p.ultiMul *= 1.4; } },
    // ---- newer upgrades ----
    { id: 'crit', r: 1, n: ['KRITISCHER HIEB', 'CRITICAL STRIKE'], d: [['+15% CHANCE AUF', 'DOPPELTEN SCHADEN'], ['+15% CHANCE FOR', 'DOUBLE DAMAGE']], apply: (p) => { p.crit = Math.min(0.75, p.crit + 0.15); } },
    { id: 'armor', n: ['PANZERUNG', 'PLATE ARMOR'], d: [['-15% ERLITTENER', 'SCHADEN'], ['-15% DAMAGE', 'TAKEN']], apply: (p) => { p.armor *= 0.85; } },
    { id: 'regen', n: ['REGENERATION', 'REGENERATION'], d: [['+1 LP ALLE', '2 SEKUNDEN'], ['+1 HP EVERY', '2 SECONDS']], apply: (p) => { p.regen += 0.5; } },
    { id: 'thorns', r: 1, n: ['DORNENRÜSTUNG', 'THORN ARMOR'], d: [['ANGREIFER NEHMEN', '60% DEINES', 'SCHADENS'], ['ATTACKERS TAKE', '60% OF YOUR', 'DAMAGE']], apply: (p) => { p.thorns += 0.6; } },
    { id: 'magnet', n: ['MÜNZMAGNET', 'COIN MAGNET'], d: [['ZIEHT BEUTE AN'], ['PULLS IN LOOT']], apply: (p) => { p.magnet += 1; } },
    { id: 'greed', n: ['GIER', 'GREED'], d: [['+50% MÜNZEN'], ['+50% COINS']], apply: (p) => { p.greed += 0.5; } },
    { id: 'lucky', n: ['GLÜCKSPILZ', 'LUCKY CHARM'], d: [['+40% BEUTE-', 'CHANCE'], ['+40% DROP', 'CHANCE']], apply: (p) => { p.luck *= 1.4; } },
    { id: 'quickdash', n: ['SCHNELLER DASH', 'QUICK DASH'], d: [['-35% DASH-', 'ABKLINGZEIT'], ['-35% DASH', 'COOLDOWN']], apply: (p) => { p.dashCdMul *= 0.65; } },
    { id: 'burn', r: 1, n: ['FEUERKLINGE', 'FLAME BLADE'], d: [['TREFFER SETZEN', 'GEGNER IN BRAND'], ['HITS SET', 'ENEMIES ABLAZE']], apply: (p) => { p.burn += 1; } },
    { id: 'frost', once: true, r: 1, n: ['FROSTKLINGE', 'FROST BLADE'], d: [['TREFFER', 'VERLANGSAMEN'], ['HITS SLOW', 'ENEMIES']], apply: (p) => { p.frost = true; } },
    { id: 'chain', r: 2, n: ['KETTENBLITZ', 'CHAIN LIGHTNING'], d: [['SCHWERER HIEB', 'SPRINGT AUF +2', 'GEGNER ÜBER'], ['HEAVY BLOW', 'ARCS TO +2', 'ENEMIES']], apply: (p) => { p.chain += 2; } },
    { id: 'wave', once: true, r: 2, n: ['SCHWERTWELLE', 'SWORD WAVE'], d: [['SCHWERER HIEB', 'SENDET EINE', 'DRUCKWELLE'], ['HEAVY BLOW', 'SENDS A', 'SHOCKWAVE']], apply: (p) => { p.swordWave = true; } },
    { id: 'second', once: true, r: 2, n: ['ZWEITE CHANCE', 'SECOND WIND'], d: [['ÜBERLEBE EINEN', 'TÖDLICHEN', 'TREFFER'], ['SURVIVE ONE', 'LETHAL HIT']], apply: (p) => { p.secondWind = true; } },
    { id: 'combo', n: ['COMBO-MEISTER', 'COMBO MASTER'], d: [['COMBO HÄLT', '+1 SEKUNDE'], ['COMBO LASTS', '+1 SECOND']], apply: (p) => { p.comboTime += 1; } },
    { id: 'charge', n: ['AUFLADUNG', 'OVERCHARGE'], d: [['+25 ULTI ZU', 'JEDER WELLE'], ['+25 ULTI EACH', 'WAVE']], apply: (p) => { p.ultiStart += 25; } },
    { id: 'execute', r: 1, n: ['HINRICHTUNG', 'EXECUTIONER'], d: [['+60% SCHADEN', 'GEGEN SCHWACHE'], ['+60% DAMAGE', 'VS WEAKENED']], apply: (p) => { p.execute += 0.6; } },
  ];
  const RARITY = [
    { w: 10, col: '#94b0c2', n: ['GEWÖHNLICH', 'COMMON'] },
    { w: 5, col: '#41a6f6', n: ['SELTEN', 'RARE'] },
    { w: 2, col: '#b55088', n: ['EPISCH', 'EPIC'] },
  ];
  // Player stats stored in the run checkpoint
  const STAT_KEYS = ['maxHp', 'dmg', 'spd', 'vamp', 'eGain', 'blockMul', 'parryWin', 'reach', 'maxJumps', 'ultiMul', 'crit', 'thorns',
    'regen', 'magnet', 'greed', 'armor', 'dashCdMul', 'burn', 'chain', 'comboTime', 'ultiStart', 'execute', 'luck'];
  const FLAG_KEYS = ['dashBlade', 'frost', 'swordWave', 'secondWind'];

  // =====================================================================
  // State
  // =====================================================================
  const G = {
    state: lang ? (Save.consent === null ? 'consent' : 'menu') : 'lang', prev: 'play', wave: 0, score: 0, hi: +Save.get('hi', 0) || 0, kills: 0, time: 0,
    enemies: [], projs: [], pickups: [], parts: [], fx: [], nums: [], ghosts: [], amb: [], bolts: [], rerolls: 0,
    queue: [], spawnT: 0, banner: null, shake: 0, freeze: 0, flash: 0, theme: -1,
    combo: 0, comboT: 0, cleared: false, clearT: 0, choices: null, sel: 0, upT: 0, overT: 0,
    click: null, mouse: null, newHi: false, tut: null, tutDone: !!Save.get('tut', false), lobby: true, dlg: null, setFrom: 'menu', toast: null, langSel: 0,
  };
  let P = null;

  function newPlayer() {
    return {
      x: W / 2, y: GROUND, vx: 0, vy: 0, face: 1, ground: true, hp: 100, maxHp: 100, energy: 0,
      state: 'idle', t: 0, inv: 0, dashCd: 0, flash: 0, step: 0, hitSet: null, buf: 0, blockT: 0, deadT: 0, specialDone: false,
      dmg: 1, spd: 1, vamp: 0, eGain: 1, blockMul: 0.25, parryWin: 0.15, reach: 1, maxJumps: 1, jumpsLeft: 1,
      dashBlade: false, dashHit: null, ultiMul: 1, taken: new Set(),
      crit: 0, thorns: 0, regen: 0, regenAcc: 0, magnet: 0, greed: 1, armor: 1, dashCdMul: 1, burn: 0, frost: false,
      chain: 0, swordWave: false, secondWind: false, comboTime: 1.8, ultiStart: 0, execute: 0, luck: 1, runCoins: 0,
    };
  }
  const pBox = (p) => ({ x: p.x - 5, y: p.y - 18, w: 10, h: 18 });
  const eBox = (e) => ({ x: e.x - e.T.bw / 2, y: e.y - e.T.bh, w: e.T.bw, h: e.T.bh });

  // =====================================================================
  // Effects
  // =====================================================================
  function fxSpr(name, x, y, fps = 18, flip = false) {
    G.fx.push({ name, x, y, t: 0, fps, flip, len: animLen(name, 'idle') });
  }
  function burst(x, y, col, n = 10, spd = 70) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = rand(spd * 0.3, spd);
      G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: rand(0.4, 0.8), max: 0.8, col, s: Math.random() < 0.3 ? 2 : 1, grav: 1 });
    }
  }
  function dust(x, y, n = 5) {
    for (let i = 0; i < n; i++) G.parts.push({ x: x + rand(-4, 4), y, vx: rand(-30, 30), vy: rand(-25, -5), life: rand(0.2, 0.4), max: 0.4, col: '#94b0c2', s: 1, grav: 0 });
  }
  const num = (s, x, y, col = '#f4f4f4') => G.nums.push({ t: String(s), x, y, vy: -32, life: 0.75, col });
  const banner = (s, sub = '', dur = 2) => { G.banner = { t: s, sub, time: 0, dur }; };
  const coinValue = () => Math.max(1, Math.round((2 + Math.floor(G.wave / 5)) * (P ? P.greed : 1)));
  function gainCoins(v, x, y) {
    shop.coins += v;
    if (P) P.runCoins += v;
    if (x !== undefined) num('+' + v, x, y, '#ffcd75');
  }
  const comboMult = () => 1 + Math.min(G.combo, 20) * 0.05;
  function addEnergy(v) {
    const before = P.energy;
    P.energy = Math.min(100, P.energy + v);
    if (before < 100 && P.energy >= 100) { sfx('ultiReady'); num(t('ulti') + ' ' + t('ultiReady'), P.x, P.y - 34, '#ffcd75'); }
  }

  // =====================================================================
  // Player
  // =====================================================================
  function setP(s) { P.state = s; P.t = 0; }

  function startAttack(chain) {
    P.step = chain ? (P.step + 1) % 3 : 0;
    setP('attack');
    P.hitSet = new Set();
    sfx('swing');
    fxSpr('slash', P.x + P.face * 14, P.y - 2, 20, P.face < 0);
    if (P.step === 2 && P.swordWave) shoot('shockwave', P.x + P.face * 12, GROUND - 4, P.face * 190, 0, 14 * P.dmg, { hostile: false, life: 0.7 });
  }

  function playerHit() {
    const p = P, reach = 26 * p.reach, heavy = p.step === 2;
    // starts slightly behind the body center so enemies hugging the knight still get hit
    const box = { x: p.face > 0 ? p.x - 6 : p.x - 2 - reach, y: p.y - 22, w: reach + 8, h: 22 };
    const dmg = (heavy ? 16 : 10) * p.dmg;
    for (const e of G.enemies) {
      if (e.state === 'dead' || e.phasing || p.hitSet.has(e) || !overlap(box, eBox(e))) continue;
      p.hitSet.add(e);
      let d = dmg * rand(0.9, 1.1);
      if (p.execute && e.hp < e.maxHp * 0.3) d *= 1 + p.execute;
      const crit = Math.random() < p.crit;
      if (crit) d *= 2;
      hitEnemy(e, d, p.face, heavy ? 1.8 : 1, false, crit);
    }
    for (const f of G.projs) {
      const k = PROJ[f.kind];
      if (f.hostile && k.ref && f.t >= 0 && overlap(box, { x: f.x - 5, y: f.y - 5, w: 10, h: 10 })) {
        f.hostile = false; f.vx = (Math.abs(f.vx) > 20 ? -f.vx : p.face * 120) * 1.4; f.vy = -Math.abs(f.vy) * 0.3;
        f.homing = 0; f.dmg = 30 * p.dmg; f.life = 3;
        sfx('block'); num(t('counter'), f.x, f.y - 8, '#73eff7'); G.freeze = 0.06;
      }
    }
  }

  function doSpecial() {
    sfx('explode'); G.shake = 7; G.flash = 0.35;
    burst(P.x, P.y - 12, '#ffcd75', 30, 140);
    burst(P.x, P.y - 12, '#73eff7', 20, 110);
    for (const e of G.enemies) {
      if (e.state === 'dead' || Math.abs(e.x - P.x) > 115) continue;
      hitEnemy(e, 55 * P.dmg * P.ultiMul, Math.sign(e.x - P.x) || 1, 2.2, true);
    }
    for (const f of G.projs) if (f.hostile && Math.abs(f.x - P.x) < 115) f.dead = true;
    tutEvent('ulti');
  }

  // Returns true if the attack connected (hit or block)
  function hurtPlayer(dmg, srcX, attacker) {
    const p = P;
    if (p.state === 'dead' || p.inv > 0 || p.state === 'special') return false;
    const from = Math.sign(srcX - p.x) || p.face;
    if (p.state === 'block' && from === p.face) {
      tutEvent('block');
      if (attacker && p.blockT < p.parryWin) {
        sfx('block'); G.freeze = 0.09; G.shake = 2;
        fxSpr('spark', p.x + p.face * 10, p.y - 12);
        num(t('parry'), p.x, p.y - 28, '#73eff7');
        addEnergy(25 * p.eGain);
        if (attacker.T.boss) attacker.cd = Math.max(attacker.cd, 1.6);
        else { setE(attacker, 'hurt'); attacker.stun = 1.0; attacker.vx = p.face * 90; }
        return true;
      }
      dmg *= p.blockMul;
      sfx('block');
      fxSpr('spark', p.x + p.face * 10, p.y - 12);
      p.vx = -from * 70;
      addEnergy(3 * p.eGain);
    } else {
      sfx('hurt');
      p.flash = 0.15; p.inv = 0.75;
      setP('hurt');
      p.vx = -from * 110; p.vy = -110; p.ground = false;
      G.shake = 4; G.combo = 0; G.comboT = 0;
    }
    dmg = Math.max(1, Math.round(dmg * p.armor));
    p.hp -= dmg;
    num('-' + dmg, p.x, p.y - 26, '#ef7d57');
    if (p.thorns && attacker && attacker.state !== 'dead' && G.enemies.includes(attacker)) {
      hitEnemy(attacker, dmg * p.thorns, from, 1, true);
    }
    if (p.hp <= 0 && p.secondWind && G.state !== 'tutorial') {
      p.secondWind = false; p.taken.delete('second');
      p.hp = Math.round(p.maxHp * 0.3); p.inv = 1.6; G.flash = 0.4;
      sfx('secondWind'); num(LI() ? 'SECOND WIND!' : 'ZWEITE CHANCE!', p.x, p.y - 36, '#a7f070');
      burst(p.x, p.y - 10, '#a7f070', 24, 100);
    }
    if (G.state === 'tutorial') p.hp = Math.max(p.hp, 20);
    if (p.hp <= 0) {
      p.hp = 0; setP('dead'); p.deadT = 0; p.vy = -120;
      sfx('playerDie'); music(null); G.shake = 6;
    }
    return true;
  }

  function updatePlayer(dt) {
    const p = P;
    p.t += dt;
    p.inv = Math.max(0, p.inv - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.flash = Math.max(0, p.flash - dt);
    p.buf = Math.max(0, p.buf - dt);
    if (pressed.attack) p.buf = 0.18;
    if (p.regen && p.state !== 'dead' && p.hp < p.maxHp) {
      p.regenAcc += p.regen * dt;
      if (p.regenAcc >= 1) { const h = Math.floor(p.regenAcc); p.regenAcc -= h; p.hp = Math.min(p.maxHp, p.hp + h); }
    }
    const aura = auraOf('knight');
    if (aura && p.state !== 'dead' && Math.random() < (Math.abs(p.vx) > 10 ? 0.5 : 0.15)) {
      G.parts.push({ x: p.x + rand(-5, 5), y: p.y - rand(2, 18), vx: rand(-8, 8), vy: rand(-30, -10), life: rand(0.3, 0.6), max: 0.6, col: pick(aura), s: 1, grav: 0 });
    }
    const dir = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);

    if (p.state === 'dead') {
      p.deadT += dt; p.vx *= 0.9;
      physicsP(dt);
      if (p.deadT > 2.2) gameOver();
      return;
    }
    const canDash = pressed.dash && p.dashCd <= 0;
    switch (p.state) {
      case 'hurt':
        p.vx *= 0.92;
        if (p.t > 0.3 && p.ground) setP('idle');
        break;
      case 'dash':
        p.vx = p.face * 250;
        if (((p.t * 60) | 0) % 2 === 0) G.ghosts.push({ x: p.x, y: p.y, flip: p.face < 0, life: 0.2 });
        if (p.dashBlade) {
          for (const e of G.enemies) {
            if (e.state === 'dead' || e.phasing || p.dashHit.has(e) || !overlap(pBox(p), eBox(e))) continue;
            p.dashHit.add(e);
            hitEnemy(e, 9 * p.dmg, p.face, 1);
          }
        }
        if (p.t > 0.17) { setP('idle'); p.vx = p.face * 60; }
        break;
      case 'attack':
        if (p.ground) {
          const blocked = G.enemies.some((e) => e.state !== 'dead' && !e.T.fly && Math.abs(e.x - p.x) < e.T.bw / 2 + 8 && Math.sign(e.x - p.x) === p.face);
          if (p.t < 0.05 && !blocked) p.vx = p.face * 50; else p.vx *= 0.6;
        }
        if (p.t >= 0.06 && p.t < 0.17) playerHit();
        if (canDash && p.t > 0.12) { dash(dir); break; }
        if (p.t > 0.16 && p.buf > 0) { p.buf = 0; startAttack(true); }
        else if (p.t > 0.3) setP('idle');
        break;
      case 'special':
        p.vx = 0;
        if (!p.specialDone && p.t > 0.35) { p.specialDone = true; doSpecial(); }
        if (p.t > 0.7) setP('idle');
        break;
      case 'block':
        p.vx *= 0.7; p.blockT += dt;
        if (dir) p.face = dir;
        if (canDash) dash(dir);
        else if (!down('block')) setP('idle');
        break;
      default: {
        p.vx = dir * 80 * p.spd;
        if (dir) p.face = dir;
        if (p.ground) p.jumpsLeft = p.maxJumps;
        if (pressed.jump && p.jumpsLeft > 0) {
          const air = !p.ground;
          p.vy = air ? -210 : -235; p.ground = false; p.jumpsLeft--;
          sfx('jump'); dust(p.x, p.y);
          if (air) burst(p.x, p.y, '#94b0c2', 6, 40);
          tutEvent('jump');
        }
        if (!down('jump') && p.vy < -90) p.vy = -90;
        if (p.buf > 0) { p.buf = 0; startAttack(false); }
        else if (pressed.special && p.energy >= 100) {
          p.energy = 0; setP('special'); p.specialDone = false; p.inv = 0.8; sfx('special');
        } else if (canDash) dash(dir);
        else if (down('block') && p.ground) { setP('block'); p.blockT = 0; }
        else p.state = !p.ground ? 'jump' : dir ? 'run' : 'idle';
      }
    }
    physicsP(dt);
  }
  function dash(dir) {
    const p = P;
    if (dir) p.face = dir;
    setP('dash'); p.inv = Math.max(p.inv, 0.22); p.dashCd = 0.55 * p.dashCdMul; p.vy = Math.min(p.vy, 0); p.dashHit = new Set();
    sfx('dash'); dust(p.x, p.y, 4);
    tutEvent('dash');
  }
  function physicsP(dt) {
    const p = P;
    p.vy += (p.state === 'dash' ? GRAV * 0.2 : GRAV) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.y >= GROUND) {
      if (!p.ground && p.vy > 160) { sfx('land'); dust(p.x, GROUND); }
      p.y = GROUND; p.vy = 0; p.ground = true;
    } else p.ground = false;
    p.x = clamp(p.x, 8, W - 8);
  }

  // =====================================================================
  // Enemies
  // =====================================================================
  function spawnEnemy(type, opt = {}) {
    const T = TYPES[type], n = Math.max(1, G.wave), loop = loopOf(n);
    const side = opt.side || (Math.random() < 0.5 ? -1 : 1);
    let hpMul = 1 + (n - 1) * 0.12, dmgMul = 1 + (n - 1) * 0.07;
    if (T.boss) { hpMul = 1 + loop * 0.7; dmgMul = 1 + loop * 0.25; }
    const elite = !T.boss && type !== 'dummy' && !opt.noElite && n >= 3 && Math.random() < (G.mod === 'elite' ? 0.6 : Math.min(0.35, (n - 2) * 0.04));
    if (elite) { hpMul *= 2; dmgMul *= 1.3; }
    const e = {
      type, T, x: opt.x !== undefined ? opt.x : side < 0 ? -16 : W + 16,
      y: opt.y !== undefined ? opt.y : T.fly ? (T.boss ? GROUND - 30 : rand(95, 120)) : GROUND,
      vx: 0, vy: 0, face: -side, elite, hp: 0, maxHp: Math.round(T.hp * hpMul), dmg: T.dmg * dmgMul,
      state: 'move', t: 0, cd: rand(0.5, 1.2), flash: 0, stun: 0, entered: !!opt.entered, tp: 1.5,
      castCd: 2.5, phase: rand(0, 6), hitDone: false, deadT: 0, blockT: 0, hop: 0.4, onGround: false,
      splits: type === 'slimeking' ? [0.66, 0.33] : [], action: null, emit: 0, done: false,
    };
    e.hp = e.maxHp;
    if (T.boss) {
      e.x = W + 24; e.face = -1;
      banner(T.name[LI()], T.title[LI()], 2.8);
      sfx('bossIntro'); G.shake = 5;
      music(T.music);
    }
    G.enemies.push(e);
    return e;
  }
  const alive = () => G.enemies.filter((e) => e.state !== 'dead').length;
  function setE(e, s) { if (e.state === 'dead') return; e.state = s; e.t = 0; }
  const rate = (e) => (e.enraged ? 0.7 : 1) * (e.elite ? 0.85 : 1) * (e.slowT > 0 ? 1.4 : 1);
  const speedOf = (e) => e.T.spd * (e.enraged ? 1.35 : 1) * (e.elite ? 1.15 : 1) * (e.slowT > 0 ? 0.55 : 1);

  function hitEnemy(e, dmg, dir, force, special, crit) {
    if (e.state === 'dead') return;
    // Duelists parry light frontal hits and riposte at once
    if (e.T.parry && !special && force < 1.5 && dir === -e.face && !e.under && ['move', 'recover', 'windup'].includes(e.state) && Math.random() < e.T.parry) {
      e.blockT = 0.35;
      sfx('clang'); fxSpr('spark', e.x + e.face * 8, e.y - e.T.bh / 2);
      num(t('parry'), e.x, e.y - e.T.bh - 6, '#ef7d57');
      if (P) P.vx = -dir * 130;
      G.freeze = Math.max(G.freeze, 0.05);
      if (e.state !== 'windup') { setE(e, 'windup'); e.action = 'slash'; }
      e.quick = true;
      return;
    }
    // Golem shield: frontal hits bounce off (except heavy blow, ulti, counter)
    if (e.T.shield && !special && force < 1.5 && dir === -e.face && e.state !== 'hurt') {
      e.blockT = 0.3;
      sfx('shieldHit'); fxSpr('spark', e.x + e.face * 8, e.y - e.T.bh / 2);
      num(t('blocked'), e.x, e.y - e.T.bh - 6, '#94b0c2');
      if (P) P.vx = -dir * 90;
      G.freeze = Math.max(G.freeze, 0.03);
      return;
    }
    dmg = Math.max(1, Math.round(dmg));
    e.hp -= dmg; e.flash = 0.12;
    // Poise: too many light hits in a row and the enemy toughens up and strikes back
    if (!e.T.boss && !special && force < 1.5 && e.type !== 'dummy' && !(e.armorT > 0)) {
      const lim = e.T.poise || (e.maxHp >= 30 ? 4 : 99);
      e.poiseN = (e.poiseT > 0 ? e.poiseN : 0) + 1; e.poiseT = 1.1;
      if (e.poiseN >= lim && e.hp > 0) {
        e.armorT = 1.4; e.poiseN = 0; sfx('poise');
        num('!', e.x, e.y - e.T.bh - 12, '#ffcd75');
        if (e.state === 'move' || e.state === 'recover' || e.state === 'hurt') { setE(e, 'windup'); e.quick = true; }
      }
    }
    num(crit ? dmg + '!' : dmg, e.x + rand(-3, 3), e.y - e.T.bh - 6, crit ? '#ffee55' : force > 1.5 ? '#ffcd75' : '#f4f4f4');
    fxSpr('spark', e.x - dir * 3, e.y - e.T.bh / 2);
    sfx(crit ? 'crit' : 'hit');
    G.freeze = Math.max(G.freeze, force > 1.5 ? 0.07 : 0.04);
    G.shake = Math.max(G.shake, force > 1.5 ? 3 : 1.5);
    if (!special) addEnergy(2.5 * P.eGain);
    if (P.vamp && P.hp > 0) P.hp = Math.min(P.maxHp, P.hp + P.vamp);
    G.combo++; G.comboT = P.comboTime;
    if (!special && e.type !== 'dummy') {
      if (P.burn) { e.burnT = 3; e.burnDps = 3 * P.burn * P.dmg; }
      if (P.frost) { e.slowT = 2; if (Math.random() < 0.5) burst(e.x, e.y - e.T.bh / 2, '#73eff7', 4, 30); }
      if (P.chain && force > 1.5) chainLightning(e, dir);
    }
    if (e.type === 'dummy') {
      e.hp = e.maxHp;
      tutEvent('attack');
      if (force > 1.5 && !special) tutEvent('combo');
      setE(e, 'hurt'); e.stun = 0.15; e.vx = 0;
      return;
    }
    if (e.type === 'slimeking') checkSplit(e);
    if (e.hp <= 0) return killEnemy(e, dir);
    if ((!e.T.boss && !(e.armorT > 0)) || special) {
      setE(e, 'hurt');
      e.stun = (e.T.boss ? 0.35 : 0.22) + 0.1 * force;
      e.vx = dir * 110 * force * e.T.kb;
      e.vy = e.T.fly ? -20 : -50 * force * e.T.kb;
      e.diving = false;
    } else e.x += dir * 2;
  }

  function chainLightning(src, dir) {
    const targets = G.enemies.filter((o) => o !== src && o.state !== 'dead' && !o.phasing && Math.hypot(o.x - src.x, o.y - src.y) < 80)
      .sort((a, b) => Math.abs(a.x - src.x) - Math.abs(b.x - src.x)).slice(0, P.chain);
    let from = src;
    for (const o of targets) {
      G.bolts.push({ x1: from.x, y1: from.y - from.T.bh / 2, x2: o.x, y2: o.y - o.T.bh / 2, life: 0.25 });
      hitEnemy(o, 12 * P.dmg, dir, 1, true);
      from = o;
    }
    if (targets.length) sfx('zap');
  }
  function checkSplit(e) {
    while (e.splits.length && e.hp / e.maxHp < e.splits[0] && e.hp > 0) {
      e.splits.shift();
      sfx('split'); burst(e.x, e.y - 12, '#38b764', 20, 100); G.shake = 4;
      for (let i = 0; i < 3; i++) {
        const s = spawnEnemy('slime', { x: clamp(e.x + (i - 1) * 18, 12, W - 12), entered: true, noElite: true });
        s.vy = -160; s.vx = (i - 1) * 70;
      }
    }
  }

  function killEnemy(e, dir) {
    if (e.state === 'dead') return;
    setE(e, 'dead');
    e.hp = 0; e.vx = dir * 70; e.vy = -100; e.tongue = 0;
    if (e.type !== 'dummy' && P) addEnergy(4 * P.eGain);
    const pts = Math.round(e.T.score * comboMult() * (e.elite ? 2.5 : 1));
    G.score += pts; G.kills++;
    num('+' + pts, e.x, e.y - e.T.bh - 14, '#a7f070');
    burst(e.x, e.y - e.T.bh / 2, e.T.color, e.T.boss ? 40 : 12, e.T.boss ? 130 : 80);
    if (e.T.boss) {
      sfx('bossDie'); G.shake = 9; G.flash = 0.5; G.freeze = 0.25;
      for (let i = 0; i < 8; i++) drop('coin', e.x, e.y - 20);
      drop('heart', e.x, e.y - 20); drop('potion', e.x, e.y - 20);
      G.projs = G.projs.filter((f) => !f.hostile);
      for (const o of G.enemies) if (o !== e && o.state !== 'dead') killEnemy(o, Math.sign(o.x - e.x) || 1);
      music(THEMES[themeOf(G.wave)].music);
    } else {
      sfx('enemyDie');
      const r = Math.random();
      if (e.elite) { drop(Math.random() < 0.5 ? 'heart' : 'potion', e.x, e.y - 10); drop('coin', e.x, e.y - 10); }
      const L = P.luck;
      if (r < 0.1 * L) drop('heart', e.x, e.y - 10);
      else if (r < 0.2 * L) drop('potion', e.x, e.y - 10);
      else if (r < Math.min(0.95, 0.75 * L)) drop('coin', e.x, e.y - 10);
    }
  }
  function drop(kind, x, y) {
    G.pickups.push({ kind, x: clamp(x, 6, W - 6), y: Math.min(y, GROUND - 4), vx: rand(-50, 50), vy: rand(-150, -80), t: 0 });
  }

  function shoot(kind, x, y, vx, vy, dmg, opt = {}) {
    G.projs.push(Object.assign({ kind, x, y, vx, vy, dmg, hostile: true, t: 0, life: 5, homing: 0 }, opt));
  }
  function aimAt(x, y, speed, spread = 0) {
    const a = Math.atan2(P.y - 10 - y, P.x - x) + spread;
    return [Math.cos(a) * speed, Math.sin(a) * speed];
  }
  function shockwaves(e, speed, life) {
    sfx('quake'); G.shake = Math.max(G.shake, 4);
    dust(e.x, GROUND, 10);
    for (const s of [-1, 1]) shoot('shockwave', e.x + s * e.T.bw / 2, GROUND - 4, s * speed, 0, e.dmg * 0.7, { life });
  }
  function meleeHit(e, extra = 6) {
    const T = e.T;
    const box = { x: e.face > 0 ? e.x : e.x - T.range - extra, y: e.y - T.bh, w: T.range + extra, h: T.bh };
    if (!e.hitDone && P.state !== 'dead' && overlap(box, pBox(P))) { e.hitDone = true; hurtPlayer(e.dmg, e.x, e); }
  }
  function bodyHit(e) {
    if (!e.hitDone && P.state !== 'dead' && overlap(eBox(e), pBox(P))) { if (hurtPlayer(e.dmg, e.x, e)) e.hitDone = true; }
  }
  function recover(e) {
    e.vx *= 0.85;
    if (e.t > e.T.recover * rate(e)) { setE(e, 'move'); e.cd = e.T.cd * rand(0.7, 1.3) * rate(e); }
  }
  function teleport(e) {
    burst(e.x, e.y - 10, e.T.color, 14, 60);
    e.x = clamp(P.x + (P.x < W / 2 ? 1 : -1) * rand(90, 130), 20, W - 20);
    burst(e.x, e.y - 10, e.T.color, 14, 60);
    sfx('teleport'); e.tp = 3.5;
  }

  const AI = {
    melee(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (adx > T.range) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) setE(e, 'windup'); }
          break;
        case 'windup':
          e.vx *= 0.7; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e) * (e.quick ? 0.5 : 1)) {
            setE(e, 'strike'); e.hitDone = false; e.quick = false;
            if (T.slam) shockwaves(e, 120, 0.8); else sfx('swing');
          }
          break;
        case 'strike':
          meleeHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    ram(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (adx > T.range) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) setE(e, 'windup'); }
          break;
        case 'windup':
          e.vx *= 0.7; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e) * (e.quick ? 0.5 : 1)) { setE(e, 'strike'); e.hitDone = false; e.quick = false; e.vx = e.face * T.lunge[0]; e.vy = T.lunge[1]; }
          break;
        case 'strike':
          bodyHit(e);
          if (e.t > 0.1 && e.onGround) e.vx *= 0.6;
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    fly(e, dx, adx) {
      const T = e.T;
      e.phasing = !!T.ghost && e.state === 'move' && ((G.time + e.phase) % 4) > 2.7;
      switch (e.state) {
        case 'move': {
          e.face = Math.sign(dx) || e.face;
          const tx = P.x - e.face * 26, ty = P.y - 34 + Math.sin(G.time * 3 + e.phase) * 6;
          const ddx = tx - e.x, ddy = ty - e.y, d = Math.hypot(ddx, ddy) || 1, sp = speedOf(e);
          e.vx = (ddx / d) * sp; e.vy = (ddy / d) * sp * 0.8;
          if (T.feathers && e.entered && e.castCd <= 0 && adx > 50) {
            e.castCd = rand(2.6, 3.6);
            for (const a of [-0.2, 0, 0.2]) { const [vx, vy] = aimAt(e.x, e.y - 6, 140, a); shoot('feather', e.x, e.y - 6, vx, vy, e.dmg * 0.6, { life: 3 }); }
            sfx('feather');
          }
          if (adx < 40 && e.cd <= 0 && !e.phasing) setE(e, 'windup');
          break;
        }
        case 'windup':
          e.vx *= 0.8; e.vy *= 0.8; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike'); e.hitDone = false;
            const [vx, vy] = aimAt(e.x, e.y, T.ghost ? 120 : 150);
            e.vx = vx; e.vy = vy + 20;
          }
          break;
        case 'strike':
          bodyHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover':
          e.vy = -45; recover(e);
          break;
      }
    },
    ranged(e, dx, adx) {
      const T = e.T, cornered = e.x <= 18 || e.x >= W - 18;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (T.teleport && adx < 40 && e.tp <= 0 && e.entered) { teleport(e); break; }
          if (!e.entered || adx > T.band[1]) e.vx = e.face * speedOf(e);
          else if (adx < T.band[0] && !cornered) e.vx = -e.face * speedOf(e) * 0.8;
          else e.vx = 0;
          if (e.entered && e.cd <= 0 && (adx <= T.band[1])) { e.vx = 0; setE(e, 'windup'); }
          break;
        case 'windup':
          e.vx *= 0.7; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike');
            if (e.type === 'archer') {
              shoot('arrow', e.x + e.face * 10, e.y - 12, e.face * 170, 0, e.dmg); sfx('arrow');
            } else {
              const [vx, vy] = aimAt(e.x + e.face * 8, e.y - 16, 75);
              shoot('orb', e.x + e.face * 8, e.y - 16, vx, vy, e.dmg, { homing: 1.4, life: 4 }); sfx('orb');
            }
          }
          break;
        case 'strike': if (e.t > T.strike) setE(e, 'recover'); break;
        case 'recover': recover(e); break;
      }
    },
    dummy(e) {
      e.vx = 0;
      const active = G.tut && TUT[G.tut.step] === 'block' && !G.tut.okT;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(P.x - e.x) || e.face;
          if (active && e.cd <= 0 && Math.abs(P.x - e.x) < 60) setE(e, 'windup');
          break;
        case 'windup': if (e.t > e.T.windup) { setE(e, 'strike'); e.hitDone = false; sfx('swing'); } break;
        case 'strike': meleeHit(e); if (e.t > e.T.strike) setE(e, 'recover'); break;
        case 'recover': if (e.t > e.T.recover) { setE(e, 'move'); e.cd = e.T.cd; } break;
      }
    },
    burrow(e, dx, adx) {
      const T = e.T;
      e.phasing = !!e.under;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (e.entered && e.castCd <= 0 && adx > 45) { e.under = true; setE(e, 'cast'); sfx('burrow'); dust(e.x, GROUND, 8); break; }
          if (adx > T.range) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) setE(e, 'windup'); }
          break;
        case 'cast': // tunnelling towards the player
          e.vx = (Math.sign(dx) || 1) * speedOf(e) * 2.2;
          if (Math.random() < 0.5) dust(e.x, GROUND, 1);
          if (adx < 8 || e.t > 2.2) { e.vx = 0; e.action = 'pop'; setE(e, 'windup'); }
          break;
        case 'windup':
          e.vx *= 0.7; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e) * (e.action === 'pop' ? 1.6 : e.quick ? 0.5 : 1)) {
            setE(e, 'strike'); e.hitDone = false; e.quick = false;
            if (e.action === 'pop') { e.under = false; e.action = null; e.vy = -170; sfx('emerge'); dust(e.x, GROUND, 10); e.castCd = rand(3.5, 5); }
            else sfx('swing');
          }
          break;
        case 'strike':
          bodyHit(e); meleeHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    lobber(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (!e.entered || adx > 150) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) { e.action = adx < 26 ? 'puff' : 'lob'; setE(e, 'windup'); } }
          break;
        case 'windup':
          e.vx = 0; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e) * (e.action === 'puff' || e.quick ? 0.5 : 1)) {
            setE(e, 'strike'); e.hitDone = false; e.quick = false; sfx('spore');
            if (e.action === 'puff') burst(e.x, e.y - 10, '#b55088', 16, 60);
            else {
              const n = e.elite ? 3 : 2, g = 260, sx = e.x + e.face * 4, sy = e.y - 20;
              for (let i = 0; i < n; i++) {
                const tt = 1 + i * 0.15, tx = clamp(P.x + rand(-10, 10) + (i - (n - 1) / 2) * 18, 6, W - 6);
                shoot('spore', sx, sy, (tx - sx) / tt, (GROUND - 6 - sy) / tt - 0.5 * g * tt, e.dmg, { grav: g, life: 4 });
              }
            }
          }
          break;
        case 'strike':
          if (e.action === 'puff' && !e.hitDone && P.state !== 'dead' && overlap({ x: e.x - 22, y: e.y - 26, w: 44, h: 26 }, pBox(P))) { e.hitDone = true; hurtPlayer(e.dmg, e.x, null); }
          if (e.t > T.strike + 0.2) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    worm(e, dx) {
      const T = e.T;
      e.phasing = !!e.under;
      switch (e.state) {
        case 'move': // travelling underground
          if (!e.under) { e.under = true; sfx('burrow'); dust(e.x, GROUND, 14); }
          e.face = Math.sign(dx) || e.face;
          e.vx = clamp(dx * 2, -speedOf(e), speedOf(e));
          if (Math.random() < 0.6) dust(e.x + rand(-12, 12), GROUND, 1);
          G.shake = Math.max(G.shake, 0.8);
          if (e.entered && e.cd <= 0) { e.action = Math.random() < 0.35 && e.hp < e.maxHp * 0.8 ? 'spit' : 'erupt'; setE(e, 'windup'); e.tx = P.x; }
          break;
        case 'windup':
          e.vx = e.action === 'erupt' ? clamp((e.tx - e.x) * 4, -60, 60) : 0;
          if (Math.random() < 0.5) dust(e.x + rand(-14, 14), GROUND, 2);
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike'); e.hitDone = false; e.under = false;
            sfx('emerge'); G.shake = 6; dust(e.x, GROUND, 20);
            const n = e.enraged ? 7 : 4;
            for (let i = 0; i < n; i++) shoot('sandball', e.x, GROUND - 30, rand(-120, 120), rand(-260, -180), e.dmg * 0.5, { grav: 420, life: 3 });
            e.spits = e.action === 'spit' ? (e.enraged ? 4 : 3) : 0; e.emit = 0.3;
          }
          break;
        case 'strike':
          bodyHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': // above ground: the window to hit it
          e.vx = 0; e.face = Math.sign(dx) || e.face;
          if (e.spits > 0) {
            e.emit -= DT;
            if (e.emit <= 0) {
              e.emit = 0.45; e.spits--;
              const [vx, vy] = aimAt(e.x + e.face * 14, e.y - 30, 150);
              shoot('sandball', e.x + e.face * 14, e.y - 30, vx, vy, e.dmg * 0.6, { life: 3 }); sfx('spore');
            }
          }
          if (e.t > T.recover * rate(e)) { setE(e, 'move'); e.cd = T.cd * rand(0.8, 1.3) * rate(e); }
          break;
      }
    },
    toad(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (e.onGround) {
            e.vx *= 0.8; e.hop -= DT;
            if (!e.entered) e.vx = e.face * speedOf(e);
            else if (e.hop <= 0 && adx > 70) { e.vy = -170; e.vx = e.face * speedOf(e) * 1.6; e.hop = 0.7; }
            if (e.entered && e.cd <= 0) {
              const r = Math.random(), minions = G.enemies.filter((o) => o.type === 'toad' && o.state !== 'dead').length;
              e.action = adx < T.range && r < 0.5 ? 'tongue' : minions < 2 && r < 0.75 ? 'croak' : 'leap';
              setE(e, e.action === 'croak' ? 'cast' : 'windup'); e.done = false; e.vx = 0;
            }
          }
          break;
        case 'windup':
          e.vx = 0; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike'); e.hitDone = false;
            if (e.action === 'leap') { e.vy = -360; e.vx = clamp((P.x - e.x) * 1.3, -200, 200); e.onGround = false; sfx('jump'); }
            else { e.tongue = 0; sfx('tongue'); }
          }
          break;
        case 'strike':
          if (e.action === 'leap') {
            bodyHit(e);
            if ((e.t > 0.2 && e.onGround) || e.t > 2.5) { shockwaves(e, 140, 1.4); G.shake = 6; setE(e, 'recover'); }
          } else {
            const out = e.t < 0.25 ? e.t / 0.25 : Math.max(0, 1 - (e.t - 0.25) / 0.25);
            e.tongue = out * T.range;
            const mx = e.x + e.face * 14, my = e.y - 14;
            const box = { x: e.face > 0 ? mx : mx - e.tongue, y: my - 4, w: e.tongue, h: 8 };
            if (!e.hitDone && P.state !== 'dead' && e.tongue > 4 && overlap(box, pBox(P))) {
              if (hurtPlayer(e.dmg, e.x, e)) { e.hitDone = true; if (P.state === 'hurt') P.vx = -e.face * 160; }
            }
            if (e.t > 0.5) {
              e.tongue = 0;
              if (e.enraged && !e.again) { e.again = true; setE(e, 'windup'); e.t = T.windup * 0.5; }
              else { e.again = false; setE(e, 'recover'); }
            }
          }
          break;
        case 'cast':
          e.vx = 0;
          if (e.t > 0.6 && !e.done) {
            e.done = true; sfx('croak'); G.shake = 3;
            for (const sd of [-1, 1]) { const m = spawnEnemy('toad', { x: clamp(e.x + sd * 26, 12, W - 12), entered: true, noElite: true }); m.vy = -150; }
            if (e.enraged) for (let i = 0; i < 5; i++) shoot('spore', e.x, e.y - 26, rand(-110, 110), rand(-240, -170), e.dmg * 0.5, { grav: 300, life: 3 });
          }
          if (e.t > 1.0) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    storm(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (e.entered && e.castCd <= 0) { e.action = 'thunder'; setE(e, 'cast'); e.vx = 0; e.done = false; e.castCd = e.enraged ? 3.2 : 4.5; break; }
          if (e.entered && e.cd <= 0 && adx > 90 && Math.random() < 0.5) { e.action = 'dash'; setE(e, 'windup'); e.vx = 0; break; }
          if (adx > T.range) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) { e.action = 'slash'; setE(e, 'windup'); } }
          break;
        case 'windup':
          e.vx *= 0.7;
          if (e.action !== 'dash' || e.t < 0.2) e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e) * (e.quick ? 0.5 : e.action === 'dash' ? 1.5 : 1)) {
            e.quick = false; setE(e, 'strike'); e.hitDone = false;
            if (e.action === 'dash') { sfx('dash'); e.vx = e.face * 260; e.emit = 0; } else sfx('swing');
          }
          break;
        case 'strike':
          if (e.action === 'dash') {
            bodyHit(e); meleeHit(e);
            e.emit -= DT;
            if (e.emit <= 0) { e.emit = 0.1; shoot('bolt', e.x, GROUND - 24, 0, 0, e.dmg * 0.5, { t: -0.5, life: 0.25 }); }
            if (e.t > 0.45 || e.x <= 20 || e.x >= W - 20) { e.vx = 0; setE(e, 'recover'); }
          } else { meleeHit(e, 14); if (e.t > T.strike) setE(e, 'recover'); }
          break;
        case 'cast':
          e.vx = 0;
          if (e.t > 0.5 && !e.done) {
            e.done = true; sfx('summon');
            const n = e.enraged ? 6 : 4;
            for (let i = 0; i < n; i++) {
              const x = i === 0 ? P.x : clamp(P.x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * rand(36, 50), 8, W - 8);
              shoot('bolt', x, GROUND - 24, 0, 0, e.dmg * 0.8, { t: -0.9 - i * (e.enraged ? 0.12 : 0.2), life: 0.25 });
            }
          }
          if (e.t > 1.0) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    slimeking(e, dx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (e.onGround) {
            e.vx *= 0.8;
            e.hop -= DT;
            if (e.hop <= 0 && e.entered) { e.vy = -150; e.vx = e.face * speedOf(e); e.hop = e.enraged ? 0.3 : 0.55; }
            else if (!e.entered) e.vx = e.face * speedOf(e);
            if (e.cd <= 0 && e.entered) setE(e, 'windup');
          }
          break;
        case 'windup':
          e.vx = 0;
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike'); e.hitDone = false;
            e.vy = -330; e.vx = clamp((P.x - e.x) * 1.4, -190, 190); e.onGround = false;
            sfx('jump');
          }
          break;
        case 'strike':
          bodyHit(e);
          if ((e.t > 0.2 && e.onGround) || e.t > T.strike) { shockwaves(e, 130, 1.6); G.shake = 6; setE(e, 'recover'); }
          break;
        case 'recover': recover(e); break;
      }
    },
    lich(e, dx, adx) {
      const T = e.T;
      e.vy = (GROUND - 3 + Math.sin(G.time * 2) * 3 - e.y) * 4;
      switch (e.state) {
        case 'move': {
          e.face = Math.sign(dx) || e.face;
          if (adx < 40 && e.tp <= 0 && e.entered) { teleport(e); break; }
          if (adx < 26 && e.cd <= 0) { setE(e, 'windup'); break; }
          e.vx = !e.entered ? e.face * speedOf(e) : adx < 70 ? -e.face * speedOf(e) : adx > 110 ? e.face * speedOf(e) : 0;
          if (e.castCd <= 0 && e.entered) {
            const skel = G.enemies.filter((o) => o.type === 'skeleton' && o.state !== 'dead').length;
            e.action = skel < 2 && Math.random() < 0.35 ? 'summon' : 'soul';
            setE(e, 'cast'); e.vx = 0; e.done = false;
            e.castCd = (e.enraged ? 1.8 : 2.6);
          }
          break;
        }
        case 'cast':
          e.vx = 0;
          if (e.t > 0.7 && !e.done) {
            e.done = true;
            if (e.action === 'summon') {
              sfx('summon'); burst(e.x, e.y - 14, '#a7f070', 20, 80);
              for (const s of [-1, 1]) {
                const sk = spawnEnemy('skeleton', { x: clamp(e.x + s * 24, 12, W - 12), entered: true, noElite: true });
                burst(sk.x, GROUND - 4, '#a7f070', 10, 50);
              }
            } else {
              const n = e.enraged ? 5 : 3;
              for (let i = 0; i < n; i++) {
                const [vx, vy] = aimAt(e.x, e.y - 18, 95, (i - (n - 1) / 2) * 0.22);
                shoot('soulfire', e.x + e.face * 8, e.y - 18, vx, vy, e.dmg * 0.7, { life: 4 });
              }
              sfx('orb');
            }
          }
          if (e.t > 1.0) setE(e, 'recover');
          break;
        case 'windup':
          e.vx = 0;
          if (e.t > T.windup * rate(e)) { setE(e, 'strike'); e.hitDone = false; sfx('swing'); }
          break;
        case 'strike':
          meleeHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
      }
    },
    demon(e, dx, adx) {
      const T = e.T;
      switch (e.state) {
        case 'move':
          e.face = Math.sign(dx) || e.face;
          if (e.castCd <= 0 && e.entered && (adx > 70 || Math.random() < 0.01)) {
            e.action = e.enraged && Math.random() < 0.5 ? 'meteor' : 'fire';
            setE(e, 'cast'); e.vx = 0; e.done = false; e.castCd = e.enraged ? 2.6 : 3.8;
          } else if (adx > T.range) e.vx = e.face * speedOf(e);
          else { e.vx = 0; if (e.cd <= 0) setE(e, 'windup'); }
          break;
        case 'windup':
          e.vx *= 0.7; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e)) { setE(e, 'strike'); e.hitDone = false; sfx('swing'); }
          break;
        case 'strike':
          meleeHit(e);
          if (e.t > T.strike) setE(e, 'recover');
          break;
        case 'recover': recover(e); break;
        case 'cast':
          e.vx = 0;
          if (e.t > 0.75 && !e.done) {
            e.done = true;
            if (e.action === 'meteor') {
              for (let i = 0; i < 6; i++) shoot('fireball', clamp(P.x + rand(-90, 90), 10, W - 10), -10 - i * 28, 0, 150, e.dmg * 0.6);
              sfx('summon');
            } else {
              const count = Math.min(3, 1 + loopOf(G.wave) + (e.enraged ? 1 : 0));
              for (let i = 0; i < count; i++) {
                shoot('fireball', e.x + e.face * 14, e.y - (Math.random() < 0.5 ? 8 : 15), e.face * (110 + i * 25), 0, e.dmg * 0.6, { t: -i * 0.3 });
              }
              sfx('fireball');
            }
          }
          if (e.t > 1.1) setE(e, 'recover');
          break;
      }
    },
    dragon(e, dx) {
      const T = e.T, sp = speedOf(e);
      switch (e.state) {
        case 'move': {
          e.face = Math.sign(dx) || e.face;
          const tx = W / 2 + Math.sin(G.time * 0.6) * 100, ty = GROUND - 30 + Math.sin(G.time * 1.7) * 8;
          e.vx = clamp((tx - e.x) * 1.5, -sp, sp); e.vy = clamp((ty - e.y) * 2, -sp, sp);
          if (e.cd <= 0 && e.entered) {
            const r = Math.random();
            e.action = r < 0.45 ? 'breath' : r < 0.8 ? 'dive' : e.enraged ? 'rain' : 'breath';
            setE(e, e.action === 'dive' ? 'cast' : 'windup'); e.diving = false; e.hitDone = false;
          }
          break;
        }
        case 'windup':
          e.vx *= 0.9; e.vy *= 0.9; e.face = Math.sign(dx) || e.face;
          if (e.t > T.windup * rate(e)) {
            setE(e, 'strike'); e.emit = 0; sfx('breath');
            if (e.action === 'rain') for (let i = 0; i < 9; i++) shoot('iceshard', rand(10, W - 10), -10 - i * 22, 0, 140, e.dmg * 0.5);
          }
          break;
        case 'strike':
          e.vx *= 0.9; e.vy *= 0.9;
          if (e.action === 'breath') {
            e.emit -= DT;
            if (e.emit <= 0) {
              e.emit = 0.07;
              const mx = e.x + e.face * 20, my = e.y - 16;
              const [vx, vy] = aimAt(mx, my, 160, rand(-0.18, 0.18));
              shoot('iceshard', mx, my, vx, vy, e.dmg * 0.35, { life: 3 });
            }
            if (e.t > T.strike) setE(e, 'recover');
          } else if (e.t > 0.4) setE(e, 'recover');
          break;
        case 'cast':
          if (!e.diving) {
            e.vx *= 0.9; e.vy = -10;
            if (e.t > 0.6) { e.diving = true; e.diveDir = Math.sign(dx) || 1; e.face = e.diveDir; e.hitDone = false; sfx('dash'); }
          } else {
            e.vx = e.diveDir * 200;
            e.vy = (GROUND - 4 - e.y) * 5;
            bodyHit(e);
            if (e.t > 2.4 || (e.diveDir > 0 && e.x > W - 34) || (e.diveDir < 0 && e.x < 34)) { e.diving = false; setE(e, 'recover'); }
          }
          break;
        case 'recover':
          // lands briefly: window for counterattacks
          e.vx *= 0.85; e.vy = (GROUND - e.y) * 4;
          if (e.t > T.recover * rate(e)) { setE(e, 'move'); e.cd = T.cd * rand(0.8, 1.2) * rate(e); }
          break;
      }
    },
  };

  function updateEnemy(e, dt) {
    const T = e.T;
    e.t += dt; e.flash -= dt; e.cd -= dt; e.tp -= dt; e.castCd -= dt; e.blockT -= dt;
    if (e.armorT > 0) e.armorT -= dt;
    if (e.poiseT > 0) e.poiseT -= dt;
    if (e.state === 'dead') {
      e.deadT += dt; e.vx *= 0.92;
      e.vy += GRAV * dt; e.x += e.vx * dt; e.y = Math.min(GROUND, e.y + e.vy * dt);
      if (e.deadT > 1.1) e.remove = true;
      return;
    }
    if (e.slowT > 0) e.slowT -= dt;
    if (e.burnT > 0) {
      e.burnT -= dt; e.burnAcc = (e.burnAcc || 0) + e.burnDps * dt;
      if (Math.random() < 0.3) G.parts.push({ x: e.x + rand(-5, 5), y: e.y - rand(0, e.T.bh), vx: 0, vy: -25, life: 0.35, max: 0.35, col: pick(['#ef7d57', '#ffcd75']), s: 1, grav: 0 });
      if (e.burnAcc >= 1) {
        const d = Math.floor(e.burnAcc); e.burnAcc -= d; e.hp -= d;
        num(d, e.x + rand(-4, 4), e.y - e.T.bh - 4, '#ef7d57'); sfx('burn');
        if (e.hp <= 0) { if (e.type === 'dummy') e.hp = e.maxHp; else return killEnemy(e, e.face < 0 ? 1 : -1); }
      }
    }
    const ea = auraOf(e.type);
    if (ea && Math.random() < 0.12) G.parts.push({ x: e.x + rand(-6, 6), y: e.y - rand(0, e.T.bh), vx: 0, vy: -18, life: 0.4, max: 0.4, col: pick(ea), s: 1, grav: 0 });
    if (!e.entered && e.x > 8 && e.x < W - 8) e.entered = true;
    e.enraged = T.boss && e.hp < e.maxHp / 2;
    if (e.enraged && !e.enrageShown) { e.enrageShown = true; num('!!!', e.x, e.y - T.bh - 10, '#ef7d57'); sfx('bossIntro'); G.shake = 4; }
    const dx = P.x - e.x;
    if (e.state === 'hurt') {
      e.vx *= 0.9; if (T.fly) e.vy *= 0.9;
      e.phasing = false; e.under = false; e.tongue = 0;
      if (e.t > e.stun) setE(e, 'move');
    } else if (P.state === 'dead') {
      e.vx *= 0.8; if (T.fly) e.vy *= 0.8;
    } else {
      AI[T.ai](e, dx, Math.abs(dx));
      if (!e.entered) { // always walk into the arena first, even if the player hugs the edge
        if (e.state === 'windup') setE(e, 'move');
        if (e.state === 'move') e.vx = (e.x < W / 2 ? 1 : -1) * speedOf(e);
      }
    }

    if (!T.fly) e.vy += GRAV * dt;
    e.x += e.vx * dt; e.y += e.vy * dt;
    if (T.fly) e.y = clamp(e.y, 30, GROUND - (T.boss ? 0 : 4));
    else if (e.y >= GROUND) { e.y = GROUND; e.vy = 0; e.onGround = true; } else e.onGround = false;
    const m = T.boss ? 16 : 6;
    if (e.entered) e.x = clamp(e.x, m, W - m);
  }

  function separate() {
    const es = G.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (a.state === 'dead' || a.T.fly) continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (b.state === 'dead' || b.T.fly) continue;
        const d = b.x - a.x, min = (a.T.bw + b.T.bw) / 2 - 2;
        if (Math.abs(d) < min) {
          const push = (min - Math.abs(d)) / 2, s = Math.sign(d) || 1;
          const wa = a.T.boss ? 0.1 : 0.5, wb = b.T.boss ? 0.1 : 0.5;
          a.x -= s * push * wa; b.x += s * push * wb;
        }
      }
    }
  }

  // =====================================================================
  // Projectiles, pickups, particles
  // =====================================================================
  function updateProjs(dt) {
    for (const f of G.projs) {
      f.t += dt;
      if (f.t < 0) continue;
      f.life -= dt;
      const k = PROJ[f.kind];
      if (f.homing && f.hostile && P.state !== 'dead') {
        const sp = Math.hypot(f.vx, f.vy), cur = Math.atan2(f.vy, f.vx);
        let d = Math.atan2(P.y - 10 - f.y, P.x - f.x) - cur;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const a = cur + clamp(d, -f.homing * dt, f.homing * dt);
        f.vx = Math.cos(a) * sp; f.vy = Math.sin(a) * sp;
      }
      if (f.grav) f.vy += f.grav * dt;
      if (f.kind === 'bolt' && !f.fired) { f.fired = true; sfx('thunder'); G.flash = Math.max(G.flash, 0.08); G.shake = Math.max(G.shake, 2); }
      f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.kind === 'shockwave' || f.kind === 'bolt') {
        if (f.kind === 'shockwave') f.y = GROUND - 4;
        if (Math.random() < 0.4) G.parts.push({ x: f.x, y: GROUND - 1, vx: rand(-10, 10), vy: rand(-40, -10), life: 0.3, max: 0.3, col: '#ffcd75', s: 1, grav: 1 });
      } else if (f.y >= GROUND - 2) {
        f.dead = true; burst(f.x, GROUND - 2, k.col, 6, 50);
        if (f.vy > 60 && !f.grav) sfx('explode');
      }
      if (f.x < -24 || f.x > W + 24 || f.y < -260 || f.life <= 0) f.dead = true;
      if (f.dead) continue;
      const box = { x: f.x - k.w / 2, y: f.y - k.h / 2, w: k.w, h: k.h };
      if (f.hostile) {
        if (!f.hitP && P.state !== 'dead' && overlap(box, pBox(P))) {
          if (hurtPlayer(f.dmg, f.x - (Math.sign(f.vx) || 0) * 20, null)) {
            if (f.kind === 'shockwave' || f.kind === 'bolt') f.hitP = true;
            else { f.dead = true; burst(f.x, f.y, k.col, 8, 60); }
          }
        }
      } else {
        for (const e of G.enemies) {
          if (e.state !== 'dead' && !e.phasing && overlap(box, eBox(e))) {
            hitEnemy(e, f.dmg, Math.sign(f.vx) || 1, 1.8, true);
            f.dead = true; sfx('explode'); burst(f.x, f.y, '#ffcd75', 10, 70);
            break;
          }
        }
      }
    }
    G.projs = G.projs.filter((f) => !f.dead);
  }

  function updatePickups(dt) {
    for (const k of G.pickups) {
      k.t += dt;
      if ((G.cleared || (P.magnet && Math.abs(P.x - k.x) < 30 + P.magnet * 35)) && P.state !== 'dead') k.vx = clamp((P.x - k.x) * 4, -160, 160);
      k.vy += GRAV * dt; k.x += k.vx * dt; k.y += k.vy * dt;
      if (k.y >= GROUND) { k.y = GROUND; k.vy = Math.abs(k.vy) > 60 ? -k.vy * 0.4 : 0; k.vx *= 0.8; }
      k.x = clamp(k.x, 4, W - 4);
      if (P.state !== 'dead' && k.t > 0.25 && Math.abs(P.x - k.x) < 10 && Math.abs(P.y - 8 - k.y) < 18) {
        k.dead = true;
        if (k.kind === 'coin') { const v = 10 * G.wave; G.score += v; gainCoins(coinValue(), k.x, k.y - 10); sfx('coin'); }
        else if (k.kind === 'heart') { P.hp = Math.min(P.maxHp, P.hp + 25); sfx('heal'); num('+25 ' + t('hp'), k.x, k.y - 10, '#a7f070'); }
        else { addEnergy(30); sfx('potion'); num('+' + t('energy'), k.x, k.y - 10, '#73eff7'); }
      }
      if (k.t > 10) k.dead = true;
    }
    G.pickups = G.pickups.filter((k) => !k.dead);
  }

  function updateParticles(dt) {
    for (const p of G.parts) {
      p.life -= dt; p.vy += GRAV * 0.5 * p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.y > GROUND) { p.y = GROUND; p.vy *= -0.3; p.vx *= 0.6; }
    }
    G.parts = G.parts.filter((p) => p.life > 0);
    for (const f of G.fx) f.t += dt;
    G.fx = G.fx.filter((f) => f.t * f.fps < f.len);
    for (const n of G.nums) { n.life -= dt; n.y += n.vy * dt; n.vy *= 0.92; }
    G.nums = G.nums.filter((n) => n.life > 0);
    for (const b of G.bolts) b.life -= dt;
    G.bolts = G.bolts.filter((b) => b.life > 0);
    for (const g of G.ghosts) g.life -= dt;
    G.ghosts = G.ghosts.filter((g) => g.life > 0);
    G.shake = Math.max(0, G.shake - dt * 14);
    G.flash = Math.max(0, G.flash - dt);
    if (G.banner) { G.banner.time += dt; if (G.banner.time > G.banner.dur) G.banner = null; }
    // Ambience: embers in Inferno, snow in Frost
    const th = THEMES[Math.max(0, G.theme)];
    if (th.embers && Math.random() < 0.25) G.amb.push({ x: rand(0, W), y: GROUND, vx: rand(-6, 6), vy: rand(-28, -12), life: rand(2, 4), col: Math.random() < 0.5 ? '#ef7d57' : '#ffcd75' });
    if (th.snow && Math.random() < 0.35) G.amb.push({ x: rand(-10, W), y: -2, vx: rand(4, 12), vy: rand(10, 22), life: 12, col: '#f4f4f4' });
    if (th.sand && Math.random() < 0.3) G.amb.push({ x: -4, y: rand(GROUND - 70, GROUND - 2), vx: rand(50, 90), vy: rand(-3, 3), life: 7, col: Math.random() < 0.5 ? '#ffcd75' : '#ef7d57' });
    if (th.spores && Math.random() < 0.15) G.amb.push({ x: rand(0, W), y: GROUND - 1, vx: rand(-4, 4), vy: rand(-12, -5), life: rand(4, 8), col: Math.random() < 0.6 ? '#a7f070' : '#b55088' });
    if (th.rain) {
      for (let i = 0; i < 2; i++) if (Math.random() < 0.7) G.amb.push({ x: rand(0, W + 60), y: -2, vx: -40, vy: rand(190, 230), life: 2, col: '#73eff7' });
      if (Math.random() < 0.0025 && G.state === 'play') G.flash = Math.max(G.flash, 0.12);
    }
    for (const a of G.amb) { a.life -= dt; a.x += (a.vx + Math.sin(G.time * 2 + a.y * 0.1) * 4) * dt; a.y += a.vy * dt; if (a.y > GROUND) a.life = 0; }
    G.amb = G.amb.filter((a) => a.life > 0);
  }

  // =====================================================================
  // Waves
  // =====================================================================
  function buildQueue(n) {
    const th = THEMES[themeOf(n)], loop = loopOf(n);
    if (isBossWave(n)) {
      const q = [th.boss];
      const escorts = { slimeking: [], lich: ['bat', 'bat'], boss: ['bat', 'slime', 'bat'], dragon: ['ghost', 'ghost'], sandworm: ['scorpion'], toadking: ['toad'], stormknight: ['harpy'] }[th.boss] || [];
      for (let i = 0; i < loop + 1; i++) q.push(...escorts);
      return q;
    }
    const inTheme = ((n - 1) % WAVES_PER_WORLD) + 1;
    let pool = th.pool.filter((x) => loop > 0 || inTheme >= x[2]);
    if (loop > 0) for (const o of THEMES) pool = pool.concat(o.pool.filter((x) => x[1] <= 2));
    let budget = 4 + Math.round(n * 2.3);
    if (G.mod === 'swarm') budget += 6;
    const q = [];
    while (budget > 0) {
      const c = pick(pool);
      if (G.mod === 'swarm' && c[1] > 2) continue;
      if (c[1] <= budget) { q.push(c[0]); budget -= c[1]; } else { q.push('slime'); budget -= 1; }
    }
    return q;
  }
  function startWave(n, resumed) {
    // random wave events for variety (not on boss waves, not in the first waves)
    G.mod = !isBossWave(n) && n >= 3 && Math.random() < 0.3 ? pick(['swarm', 'elite', 'ambush']) : null;
    G.wave = n; G.queue = buildQueue(n); G.spawnT = 1.4; G.cleared = false; G.clearT = 0;
    const ti = themeOf(n), newTheme = ti !== G.theme;
    setTheme(ti);
    if (isBossWave(n)) {
      banner(t('wave') + ' ' + n, t('bossfight'), 2);
      G.spawnT = 2.6;
    } else {
      banner(t('wave') + ' ' + n, newTheme ? t('themes')[ti] : G.mod ? t('mod_' + G.mod) : t('ready'), 2);
      music(THEMES[ti].music);
    }
    sfx('waveStart');
    if (P && P.ultiStart && n > 1 && !resumed) addEnergy(P.ultiStart);
    saveRun();
  }
  // Checkpoint at the start of every wave
  function saveRun() {
    if (!Save.consent || !P) return;
    const p = P, r3 = (v) => Math.round(v * 1000) / 1000;
    Save.set('run', {
      w: G.wave, s: G.score, k: G.kills, hp: Math.ceil(p.hp), mh: p.maxHp, en: Math.floor(p.energy),
      st: Object.fromEntries(STAT_KEYS.map((k) => [k, r3(p[k])])), fl: FLAG_KEYS.filter((k) => p[k]), tk: [...p.taken].join(','), rc: p.runCoins,
    });
    saveShop();
    G.toast = { t: t('saved'), time: 0 };
  }
  function savedRun() {
    const r = Save.get('run', null);
    return r && typeof r === 'object' && r.w >= 1 ? r : null;
  }
  function continueRun() {
    const r = savedRun();
    if (!r) return startGame();
    resetRun();
    const p = P, num0 = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    if (r.st && typeof r.st === 'object') {
      for (const k of STAT_KEYS) p[k] = num0(r.st[k], p[k]);
      for (const k of FLAG_KEYS) p[k] = Array.isArray(r.fl) && r.fl.includes(k);
    } else {
      // save from an older version
      Object.assign(p, {
        maxHp: num0(r.mh, 100), dmg: num0(r.dmg, 1), spd: num0(r.spd, 1), vamp: num0(r.vamp, 0), eGain: num0(r.eg, 1),
        blockMul: num0(r.bm, 0.25), parryWin: num0(r.pw, 0.15), reach: num0(r.re, 1), maxJumps: num0(r.mj, 1),
        dashBlade: !!r.db, ultiMul: num0(r.um, 1),
      });
    }
    p.energy = clamp(num0(r.en, 0), 0, 100);
    p.runCoins = num0(r.rc, 0);
    p.taken = new Set(Array.isArray(r.tk) ? r.tk : String(r.tk || '').split(',').filter(Boolean));
    p.hp = clamp(num0(r.hp, p.maxHp), 1, p.maxHp);
    G.score = num0(r.s, 0); G.kills = num0(r.k, 0);
    G.state = 'play'; G.lobby = false;
    sfx('select');
    startWave(Math.max(1, Math.floor(r.w)), true);
  }
  function resetRun() {
    P = newPlayer();
    Object.assign(G, {
      score: 0, kills: 0, enemies: [], projs: [], pickups: [], parts: [], fx: [], nums: [], ghosts: [], queue: [], bolts: [], rerolls: 0,
      combo: 0, comboT: 0, shake: 0, flash: 0, freeze: 0, newHi: false, banner: null, tut: null, wave: 0, cleared: false,
    });
  }
  // New run: always the tutorial first, then wave 1
  function startGame() { startTutorial(); }
  function beginWaves() {
    resetRun();
    G.state = 'play'; G.lobby = false;
    sfx('select');
    startWave(1);
  }
  function gameOver() {
    G.state = 'over'; G.overT = 0; G.sel = 0;
    if (G.score > G.hi) { G.hi = G.score; G.newHi = true; Save.set('hi', G.hi); }
    Save.del('run');
    saveShop();
    music('title');
  }
  function openUpgrade() {
    G.choices = rollChoices(); G.sel = 1; G.upT = 0; G.state = 'upgrade'; G.rerolls = 0;
  }
  function rollChoices(exclude = []) {
    let pool = UPGRADES.filter((u) => !(u.id === 'heal' && P.hp >= P.maxHp) && !(u.once && P.taken.has(u.id)));
    const fresh = pool.filter((u) => !exclude.includes(u));
    if (fresh.length >= 3) pool = fresh;
    const choices = [];
    while (choices.length < 3 && pool.length) {
      const total = pool.reduce((a, u) => a + RARITY[u.r || 0].w, 0);
      let roll = Math.random() * total, i = 0;
      while (i < pool.length - 1 && (roll -= RARITY[pool[i].r || 0].w) > 0) i++;
      choices.push(pool.splice(i, 1)[0]);
    }
    return choices;
  }
  const rerollCost = () => 15 + G.rerolls * 10;
  const REROLL = { x: W / 2 - 62, y: 141, w: 124, h: 15 };
  function reroll() {
    const c = rerollCost();
    if (shop.coins < c) { sfx('denied'); G.shake = 2; return; }
    shop.coins -= c; G.rerolls++;
    G.choices = rollChoices(G.choices);
    G.upT = 0.25;
    sfx('reroll');
  }
  const cardRect = (i) => ({ x: W / 2 + (i - 1) * 100 - 45, y: 50, w: 90, h: 84 });
  function chooseUpgrade(i) {
    const u = G.choices[i];
    if (!u) return;
    u.apply(P); P.taken.add(u.id);
    P.hp = Math.min(P.hp, P.maxHp);
    sfx('potion');
    G.state = 'play'; G.choices = null;
    startWave(G.wave + 1);
  }

  // =====================================================================
  // Tutorial
  // =====================================================================
  const TUT = ['move', 'jump', 'attack', 'combo', 'block', 'dash', 'ulti', 'done'];
  const TUT_NEED = { jump: 2, attack: 3, combo: 1, block: 2, dash: 2, ulti: 1 };
  function startTutorial() {
    resetRun();
    G.state = 'tutorial'; G.lobby = false;
    G.tut = { step: 0, n: 0, moved: 0, lastX: P.x, okT: 0, doneT: 0 };
    P.x = 80; G.tut.lastX = P.x;
    setTheme(0);
    spawnEnemy('dummy', { x: 220, entered: true, side: 1 });
    music('tutorial'); sfx('select');
  }
  function tutEvent(kind) {
    const tu = G.tut;
    if (G.state !== 'tutorial' || !tu || tu.okT > 0 || TUT[tu.step] !== kind) return;
    tu.n++;
    if (tu.n >= TUT_NEED[kind]) tutStepDone();
    else sfx('menu');
  }
  function tutStepDone() {
    G.tut.okT = 1.0;
    sfx('step');
    num(t('ok'), P.x, P.y - 34, '#a7f070');
  }
  function updateTutorial(dt) {
    const tu = G.tut;
    if (TUT[tu.step] === 'move' && !tu.okT) {
      tu.moved += Math.abs(P.x - tu.lastX);
      if (tu.moved > 90) tutStepDone();
    }
    tu.lastX = P.x;
    if (tu.okT > 0) {
      tu.okT -= dt;
      if (tu.okT <= 0) {
        tu.okT = 0; tu.step++; tu.n = 0;
        P.hp = P.maxHp;
        const s = TUT[tu.step];
        if (s === 'ulti') P.energy = 100;
        if (s === 'done') { G.tutDone = true; Save.set('tut', true); sfx('waveClear'); }
      }
    }
    if (TUT[tu.step] === 'done') {
      tu.doneT += dt;
      if (tu.doneT > 3) beginWaves();
    }
  }

  // =====================================================================
  // Menus
  // =====================================================================
  const fsAvailable = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function toggleFullscreen() {
    try {
      const el = document.documentElement;
      if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    } catch (e) { /* not supported */ }
  }
  function toggleMute() { settings.muted = !settings.muted; applyAudio(); Save.set('muted', settings.muted); }
  const toast = (s, ic) => { G.toast = { t: s, time: 0, icon: ic }; };
  function setLang(l) { lang = l; Save.set('lang', l); applyDomLang(); }

  function goMenu() {
    if (P && G.wave) {
      if (G.score > G.hi) { G.hi = G.score; Save.set('hi', G.hi); }
      if (P.state === 'dead') Save.del('run'); // leaving during the death animation is still a defeat
    }
    const r = G.wave ? savedRun() : null; // checkpoint will be replayed: drop coins earned since then
    if (r) shop.coins = Math.max(0, shop.coins - Math.max(0, P.runCoins - (+r.rc || 0)));
    saveShop();
    resetRun();
    G.state = 'menu'; G.lobby = true; G.sel = 0;
    setTheme(0); music('lobby');
  }
  function mainItems() {
    const r = savedRun(), items = [];
    if (r) items.push({ id: 'cont', label: t('cont'), sub: t('wave') + ' ' + r.w, icon: 'icon_continue' });
    items.push({ id: 'play', label: r ? t('newgame') : t('play'), icon: 'icon_play' });
    if (SKINS.length) items.push({ id: 'shop', label: t('shop'), icon: 'coin', sub: String(shop.coins) });
    items.push({ id: 'settings', label: t('settings'), icon: 'icon_settings' });
    return items;
  }
  const MAIN = { x: 12, y: 60, w: 164 };
  const mainRects = (items) => items.map((_, i) => ({ x: MAIN.x + 14, y: MAIN.y + 6 + i * 19, w: MAIN.w - 22, h: 16 }));
  const basePause = () => [
    { id: 'resume', label: t('resume'), icon: 'icon_play' },
    { id: 'settings', label: t('settings'), icon: 'icon_settings' },
    { id: 'menu', label: t('tomenu'), icon: 'icon_back' },
  ];
  const pauseItems = () => { const b = basePause(); return G.prev === 'tutorial' ? [b[0], { id: 'skip', label: t('skiptut'), icon: 'icon_continue' }, ...b.slice(1)] : b; };
  const overItems = () => [{ id: 'retry', label: t('retry'), icon: 'icon_play' }, { id: 'menu', label: t('tomenu'), icon: 'icon_back' }];
  const dlgItems = () => [{ id: 'yes', label: t('yes'), icon: 'icon_check', center: true }, { id: 'no', label: t('no'), icon: 'icon_cross', center: true }];
  const consentItems = () => [{ id: 'yes', label: t('c_yes'), icon: 'icon_check', center: true }, { id: 'no', label: t('c_no'), icon: 'icon_cross', center: true }];
  const colRects = (items, y0, w = 136) => items.map((_, i) => ({ x: Math.round(W / 2 - w / 2), y: y0 + i * 19, w, h: 16 }));
  const rowRects = (items, y, w = 104, gap = 10) => {
    const total = items.length * w + (items.length - 1) * gap;
    return items.map((_, i) => ({ x: Math.round(W / 2 - total / 2 + i * (w + gap)), y, w, h: 16 }));
  };
  const PAUSE_Y = 82, OVER_Y = 124, DLG_Y = 116, CONSENT_Y = 136;
  const langRects = () => [{ x: W / 2 - 100, y: 70, w: 90, h: 34 }, { x: W / 2 + 10, y: 70, w: 90, h: 34 }];

  // Returns the id of the chosen entry or null
  function listInput(items, rects, horizontal) {
    const n = items.length, ok = (i) => !items[i].disabled;
    if (mouseMoved && G.mouse) {
      rects.forEach((r, i) => { if (inRect(G.mouse, r) && G.sel !== i && ok(i)) { G.sel = i; sfx('menu'); } });
      mouseMoved = false;
    }
    const step = (d) => { for (let k = 0; k < n; k++) { G.sel = (G.sel + d + n) % n; if (ok(G.sel)) break; } sfx('menu'); };
    if (horizontal ? pressed.left : pressed.up) step(-1);
    if (horizontal ? pressed.right : pressed.down) step(1);
    G.sel = clamp(G.sel, 0, n - 1);
    if (G.click) for (let i = 0; i < n; i++) if (inRect(G.click, rects[i]) && ok(i)) { G.sel = i; sfx('select'); return items[i].id; }
    if (pressed.confirm && ok(G.sel)) { sfx('select'); return items[G.sel].id; }
    return null;
  }

  // Yes/no dialog over the current screen
  function ask(textStr, yes) {
    G.dlg = { text: textStr, yes, from: G.state, fromSel: G.sel };
    G.state = 'confirm'; G.sel = 1; // default: NO
  }

  // =====================================================================
  // Shop: skins individually or as a pack
  // =====================================================================
  const TABS = ['packs', 'knight', 'enemies', 'bosses'];
  const BOSS_T = ['slimeking', 'sandworm', 'lich', 'toadking', 'boss', 'stormknight', 'dragon'];
  const TARGET_ORDER = ['knight', 'slime', 'bat', 'skeleton', 'orc', 'spider', 'ghost', 'archer', 'mage', 'golem', 'scorpion', 'mummy', 'toad', 'shroom', 'harpy', 'duelist', ...BOSS_T];
  const PACK = {};
  for (const p of PACKS) PACK[p.id] = p;
  const SORTED = PACKS.flatMap((p) => SKINS.filter((s) => s.pack === p.id).sort((a, b) => TARGET_ORDER.indexOf(a.target) - TARGET_ORDER.indexOf(b.target)));
  const PER_PAGE = 8;
  const SHOPL = { gx: 8, gy: 36, cw: 47, ch: 56, gap: 3 };
  const shopCard = (i) => ({ x: SHOPL.gx + (i % 4) * (SHOPL.cw + SHOPL.gap), y: SHOPL.gy + Math.floor(i / 4) * (SHOPL.ch + SHOPL.gap), w: SHOPL.cw, h: SHOPL.ch });
  const shopTab = (i) => ({ x: 8 + i * 50, y: 20, w: 48, h: 13 });
  const SHOP_DETAIL = { x: 210, y: 20, w: 104, h: 148 };
  const SHOP_BTN1 = { x: 216, y: 132, w: 92, h: 14 };
  const SHOP_BTN2 = { x: 216, y: 149, w: 92, h: 14 };
  const SHOP_BACK = { x: 4, y: 3, w: 58, h: 14 };
  const PAGER_L = { x: 66, y: 154, w: 16, h: 12 }, PAGER_R = { x: 130, y: 154, w: 16, h: 12 };

  function shopItems(tab) {
    if (tab === 'packs') return PACKS.map((p) => ({ kind: 'pack', pack: p }));
    const list = tab === 'knight' ? [{ kind: 'default', target: 'knight' }] : [];
    for (const s of SORTED) {
      const boss = BOSS_T.includes(s.target);
      if ((tab === 'knight' && s.target === 'knight') || (tab === 'enemies' && s.target !== 'knight' && !boss) || (tab === 'bosses' && boss)) {
        list.push({ kind: 'skin', skin: s });
      }
    }
    return list;
  }
  function packState(p) {
    const list = SKINS.filter((s) => s.pack === p.id);
    const owned = list.filter((s) => shop.owned.has(s.id));
    const rest = list.filter((s) => !shop.owned.has(s.id)).reduce((a, s) => a + (+s.price || 0), 0);
    const price = rest ? Math.max(5, Math.round((rest * 0.6) / 5) * 5) : 0;
    const allEq = owned.length > 0 && owned.every((s) => shop.equip[s.target] === s.id);
    return { list, owned, price, allEq };
  }
  const skinName = (s) => s.name[LI()] || s.name[0];
  const packName = (p) => (p.name && (p.name[LI()] || p.name[0])) || p.id.toUpperCase();
  const targetName = (tg) => (TYPES[tg] && TYPES[tg].name ? TYPES[tg].name[LI()] : (t('tn')[tg] || tg.toUpperCase()));
  function equipSkin(s, on) {
    if (on) shop.equip[s.target] = s.id; else if (shop.equip[s.target] === s.id) delete shop.equip[s.target];
  }
  function purchase(price, label, onBuy, big) {
    if (shop.coins < price) { sfx('denied'); toast(t('noMoney'), 'coin'); return; }
    ask(label, () => {
      if (shop.coins < price) { sfx('denied'); toast(t('noMoney'), 'coin'); return; }
      shop.coins -= price;
      onBuy();
      saveShop();
      sfx(big ? 'buyBig' : 'buy'); toast(t('bought'), 'coin');
      for (let i = 0; i < (big ? 30 : 12); i++) G.parts.push({ x: SHOP_DETAIL.x + SHOP_DETAIL.w / 2 + rand(-20, 20), y: 100, vx: rand(-60, 60), vy: rand(-120, -40), life: 0.8, max: 0.8, col: pick(['#ffcd75', '#f4f4f4', '#ef7d57']), s: 1, grav: 1 });
    });
  }
  // actions: [0] = main button, [1] = second button
  function shopActions(item) {
    if (!item) return [];
    if (item.kind === 'default') {
      const eq = !shop.equip.knight;
      return [{ label: t('equip'), disabled: eq, run() { delete shop.equip.knight; sfx('equip'); saveShop(); } }];
    }
    if (item.kind === 'skin') {
      const s = item.skin;
      if (!shop.owned.has(s.id)) {
        return [{ label: t('buy'), price: s.price, run() { purchase(s.price, t('buyAsk', skinName(s), s.price), () => { shop.owned.add(s.id); equipSkin(s, true); }); } }];
      }
      const eq = shop.equip[s.target] === s.id;
      return [{ label: eq ? t('unequip') : t('equip'), run() { equipSkin(s, !eq); sfx('equip'); saveShop(); } }];
    }
    const p = item.pack, st = packState(p), acts = [];
    const toggleAll = { label: st.allEq ? t('unequip') : t('equipAll'), run() { for (const s of st.owned) equipSkin(s, !st.allEq); sfx('equip'); saveShop(); } };
    if (st.price > 0) {
      acts.push({ label: t('buyPack'), price: st.price, run() {
        purchase(st.price, t('packAsk', packName(p), st.list.length - st.owned.length, st.price), () => {
          for (const s of st.list) { shop.owned.add(s.id); equipSkin(s, true); }
        }, true);
      } });
      if (st.owned.length) acts.push(toggleAll);
    } else acts.push(toggleAll);
    return acts;
  }
  function openShop() {
    G.state = 'shop';
    G.shopUI = G.shopUI || { tab: 0, page: 0, sel: 0 };
    music('shop');
  }
  function leaveShop() {
    G.state = 'menu'; sfx('back'); music('lobby');
    G.sel = Math.max(0, mainItems().findIndex((i) => i.id === 'shop'));
  }
  function updateShop() {
    const S = G.shopUI, items = shopItems(TABS[S.tab]);
    const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
    S.page = clamp(S.page, 0, pages - 1);
    let gi = clamp(S.page * PER_PAGE + S.sel, 0, Math.max(0, items.length - 1));
    if (pressed.pause) return leaveShop();
    const setTab = (i) => { S.tab = (i + TABS.length) % TABS.length; S.page = 0; S.sel = 0; sfx('menu'); };
    if (pressed.special) return setTab(S.tab - 1); // Q
    if (pressed.dash) return setTab(S.tab + 1); // E
    const moveTo = (n) => { n = clamp(n, 0, items.length - 1); if (n !== gi) { gi = n; sfx('menu'); } };
    if (pressed.left) moveTo(gi - 1);
    if (pressed.right) moveTo(gi + 1);
    if (pressed.up) moveTo(gi - 4);
    if (pressed.down) moveTo(gi + 4);
    S.page = Math.floor(gi / PER_PAGE); S.sel = gi % PER_PAGE;
    const onPage = items.slice(S.page * PER_PAGE, S.page * PER_PAGE + PER_PAGE);
    if (mouseMoved && G.mouse) {
      mouseMoved = false;
    }
    const acts = shopActions(items[S.page * PER_PAGE + S.sel]);
    const run = (a) => { if (!a) return; if (a.disabled) { sfx('denied'); return; } sfx('select'); a.run(); };
    if (pressed.confirm) run(acts[0]);
    if (pressed.alt) run(acts[1]);
    const c = G.click;
    if (!c) return;
    if (inRect(c, SHOP_BACK)) return leaveShop();
    for (let i = 0; i < TABS.length; i++) if (inRect(c, shopTab(i))) return setTab(i);
    if (inRect(c, PAGER_L) && S.page > 0) { S.page--; S.sel = 0; sfx('menu'); return; }
    if (inRect(c, PAGER_R) && S.page < pages - 1) { S.page++; S.sel = 0; sfx('menu'); return; }
    for (let i = 0; i < onPage.length; i++) if (inRect(c, shopCard(i))) { S.sel = i; sfx('menu'); return; }
    if (inRect(c, SHOP_BTN1)) run(acts[0]);
    else if (inRect(c, SHOP_BTN2)) run(acts[1]);
  }

  // ---------- Settings ----------
  function setVol(k, v) {
    const nv = clamp(Math.round(v), 0, 10);
    if (nv === settings[k]) return;
    settings[k] = nv; applyAudio(); Save.set(k, nv); sfx('tick');
  }
  function settingsRows() {
    const rows = [
      { id: 'lang', icon: 'icon_lang', label: t('s_lang'), value: lang === 'en' ? 'ENGLISH' : 'DEUTSCH', change() { setLang(lang === 'en' ? 'de' : 'en'); } },
      { id: 'input', icon: 'icon_controls', label: t('input'), value: touchUI ? 'TOUCH' : t('mk'), change() { touchUI = !touchUI; Save.set('touch', touchUI); applyTouchUI(); } },
      { id: 'mus', icon: 'icon_music', label: t('s_music'), slider: settings.mus, change(d) { setVol('mus', settings.mus + d); } },
      { id: 'sfx', icon: 'icon_sfx', label: t('s_sfx'), slider: settings.sfx, change(d) { setVol('sfx', settings.sfx + d); } },
      { id: 'shake', icon: 'icon_shake', label: t('s_shake'), value: settings.shake ? t('on') : t('off'), change() { settings.shake = !settings.shake; Save.set('shake', settings.shake); } },
    ];
    if (fsAvailable()) rows.push({ id: 'full', icon: 'icon_fullscreen', label: t('full'), value: isFull() ? t('on') : t('off'), change() { toggleFullscreen(); } });
    rows.push({
      id: 'save', icon: 'icon_save', label: t('s_save'), value: Save.consent ? t('on') : t('off'),
      change() {
        if (Save.consent) ask(t('saveOffAsk'), () => { Save.setConsent(false); toast(t('deleted')); });
        else { Save.setConsent(true, snapshot()); if (P && !G.lobby && G.wave) saveRun(); sfx('save'); toast(t('saved')); }
      },
    });
    rows.push({
      id: 'del', icon: 'icon_trash', label: t('s_delete'), disabled: !Save.consent,
      action() { ask(t('delAsk'), () => { Save.del('run'); Save.del('hi'); Save.del('tut'); G.hi = 0; G.tutDone = false; shop.coins = 0; shop.owned.clear(); shop.equip = {}; saveShop(); toast(t('deleted')); }); },
    });
    rows.push({ id: 'back', icon: 'icon_back', label: t('back'), action() { leaveSettings(); } });
    return rows;
  }
  const SET = { x: 34, y: 10, w: 252, h: 160 };
  const settingsRects = (rows) => rows.map((_, i) => ({ x: SET.x + 10, y: SET.y + 24 + i * 14, w: SET.w - 20, h: 12 }));
  const valueBox = (r) => ({ x: r.x + r.w - 106, y: r.y, w: 104, h: r.h });
  const sliderBox = (r) => { const v = valueBox(r); return { x: v.x + 12, y: r.y + 3, w: 72, h: 6 }; };
  function openSettings() { G.setFrom = G.state; G.state = 'settings'; G.sel = 0; }
  function leaveSettings() {
    G.state = G.setFrom;
    G.sel = G.setFrom === 'pause' ? 1 : Math.max(0, mainItems().findIndex((i) => i.id === 'settings'));
    sfx('back');
  }
  function updateSettings() {
    const rows = settingsRows(), rects = settingsRects(rows), n = rows.length;
    if (pressed.pause) { leaveSettings(); return; }
    if (mouseMoved && G.mouse) {
      rects.forEach((r, i) => { if (inRect(G.mouse, r) && G.sel !== i && !rows[i].disabled) G.sel = i; });
      mouseMoved = false;
    }
    const step = (d) => { for (let k = 0; k < n; k++) { G.sel = (G.sel + d + n) % n; if (!rows[G.sel].disabled) break; } sfx('menu'); };
    if (pressed.up) step(-1);
    if (pressed.down) step(1);
    G.sel = clamp(G.sel, 0, n - 1);
    const row = rows[G.sel];
    const use = (rw, d) => {
      if (rw.action) { sfx('select'); rw.action(); }
      else { rw.change(d); if (rw.slider === undefined) sfx('select'); }
    };
    if (!row.disabled) {
      if (row.change && pressed.left) row.change(-1), row.slider === undefined && sfx('select');
      if (row.change && pressed.right) row.change(1), row.slider === undefined && sfx('select');
      if (pressed.confirm) use(row, 1);
    }
    if (G.click) {
      for (let i = 0; i < n; i++) {
        const r = rects[i], rw = rows[i];
        if (!inRect(G.click, r) || rw.disabled) continue;
        G.sel = i;
        if (rw.slider !== undefined) {
          const sb = sliderBox(r);
          if (G.click.x >= sb.x - 2 && G.click.x <= sb.x + sb.w + 2) setVol(rw.id, ((G.click.x - sb.x) / sb.w) * 10);
          else rw.change(G.click.x < sb.x ? -1 : 1);
        } else use(rw, 1);
        break;
      }
    }
  }

  function playStateMusic() {
    if (G.state === 'shop' || (G.state === 'confirm' && G.dlg && G.dlg.from === 'shop')) music('shop');
    else if (G.lobby) music('lobby');
    else if (G.state === 'over') music('title');
    else if (G.state === 'tutorial' || (G.state === 'pause' && G.prev === 'tutorial')) music('tutorial');
    else if (G.wave) {
      const boss = G.enemies.find((e) => e.T.boss && e.state !== 'dead');
      music(boss ? boss.T.music : THEMES[themeOf(G.wave)].music);
    }
  }
  function autoPause() {
    if (G.state === 'play' || G.state === 'tutorial') { G.prev = G.state; G.state = 'pause'; G.sel = 0; }
  }
  function afterLanguage() {
    G.sel = 0;
    if (Save.consent === null) G.state = 'consent';
    else { G.state = 'menu'; music('lobby'); }
  }

  // =====================================================================
  // Update
  // =====================================================================
  function updateWorld(dt) {
    updatePlayer(dt);
    for (const e of G.enemies) updateEnemy(e, dt);
    separate();
    G.enemies = G.enemies.filter((e) => !e.remove);
    updateProjs(dt);
    updatePickups(dt);
    updateParticles(dt);
    if (G.comboT > 0) { G.comboT -= dt; if (G.comboT <= 0) G.combo = 0; }
  }

  function update(dt) {
    G.time += dt;
    if (pressed.mute) toggleMute();
    if (G.toast) { G.toast.time += dt; if (G.toast.time > 2) G.toast = null; }
    // do not lose attack inputs during hitstop
    if (P && pressed.attack && G.freeze > 0) P.buf = 0.18;
    switch (G.state) {
      case 'lang': {
        updateParticles(dt);
        const rs = langRects();
        if (pressed.left || pressed.right) { G.langSel = 1 - G.langSel; sfx('menu'); }
        if (mouseMoved && G.mouse) { rs.forEach((r, i) => { if (inRect(G.mouse, r)) G.langSel = i; }); mouseMoved = false; }
        let chosen = pressed.confirm ? G.langSel : -1;
        if (G.click) rs.forEach((r, i) => { if (inRect(G.click, r)) chosen = i; });
        if (chosen >= 0) { setLang(chosen ? 'en' : 'de'); sfx('select'); afterLanguage(); }
        return;
      }
      case 'consent': {
        updateParticles(dt);
        const items = consentItems();
        const id = listInput(items, rowRects(items, CONSENT_Y, 110), true);
        if (id === 'yes') { Save.setConsent(true, snapshot()); sfx('save'); toast(t('saved')); }
        else if (id === 'no') Save.setConsent(false);
        if (id) { G.state = 'menu'; G.sel = 0; music('lobby'); }
        return;
      }
      case 'menu': {
        updateParticles(dt);
        const items = mainItems();
        const id = listInput(items, mainRects(items));
        if (id === 'cont') continueRun();
        else if (id === 'play') { const r = savedRun(); if (r) ask(t('overwrite', r.w), () => startGame()); else startGame(); }
        else if (id === 'settings') openSettings();
        else if (id === 'shop') { sfx('select'); openShop(); }
        return;
      }
      case 'shop':
        updateParticles(dt);
        updateShop();
        return;
      case 'settings':
        updateParticles(dt);
        updateSettings();
        return;
      case 'confirm': {
        updateParticles(dt);
        const d = G.dlg;
        if (pressed.pause) { G.state = d.from; G.sel = d.fromSel; sfx('back'); return; }
        const items = dlgItems();
        const id = listInput(items, rowRects(items, DLG_Y, 80), true);
        if (id) { G.state = d.from; G.sel = d.fromSel; G.dlg = null; }
        if (id === 'yes') d.yes();
        return;
      }
      case 'over': {
        G.overT += dt;
        updateParticles(dt);
        if (G.overT < 1) return;
        const items = overItems();
        const id = listInput(items, colRects(items, OVER_Y));
        if (id === 'retry') startGame();
        else if (id === 'menu') goMenu();
        return;
      }
      case 'pause': {
        if (pressed.pause) { G.state = G.prev; sfx('pause'); return; }
        const items = pauseItems();
        const id = listInput(items, colRects(items, PAUSE_Y));
        if (id === 'resume') { G.state = G.prev; sfx('pause'); }
        else if (id === 'skip') beginWaves();
        else if (id === 'settings') openSettings();
        else if (id === 'menu') goMenu();
        return;
      }
      case 'upgrade': {
        G.upT += dt;
        updateParticles(dt);
        if (G.upT < 0.4) return;
        if (pressed.left) { G.sel = (G.sel + 2) % 3; sfx('menu'); }
        if (pressed.right) { G.sel = (G.sel + 1) % 3; sfx('menu'); }
        if (mouseMoved && G.mouse) { for (let i = 0; i < 3; i++) if (inRect(G.mouse, cardRect(i))) G.sel = i; mouseMoved = false; }
        if (pressed.one) return chooseUpgrade(0);
        if (pressed.two) return chooseUpgrade(1);
        if (pressed.three) return chooseUpgrade(2);
        if (pressed.reroll || (G.click && inRect(G.click, REROLL))) return reroll();
        if (pressed.confirm) return chooseUpgrade(G.sel);
        if (G.click) for (let i = 0; i < 3; i++) if (inRect(G.click, cardRect(i))) return chooseUpgrade(i);
        return;
      }
      case 'tutorial':
        if (pressed.pause) { autoPause(); sfx('pause'); return; }
        if (G.freeze > 0) { G.freeze -= dt; G.held = true; return; }
        updateWorld(dt);
        if (P.state === 'dead') { P.hp = P.maxHp; setP('idle'); }
        updateTutorial(dt);
        return;
    }
    // play
    if (pressed.pause) { autoPause(); sfx('pause'); return; }
    if (G.freeze > 0) { G.freeze -= dt; G.held = true; return; }
    updateWorld(dt);
    if (P.state === 'dead') return;
    if (G.queue.length) {
      G.spawnT -= dt;
      const maxAlive = Math.min(8, 3 + Math.floor(G.wave / 2)) + (G.mod === 'swarm' ? 3 : 0);
      if (G.spawnT <= 0 && alive() < maxAlive) {
        spawnEnemy(G.queue.shift(), G.mod === 'ambush' ? { side: -1 } : {});
        if (G.mod === 'ambush' && G.queue.length) spawnEnemy(G.queue.shift(), { side: 1 });
        G.spawnT = (rand(0.7, 1.6) - Math.min(0.4, G.wave * 0.03)) * (G.mod === 'swarm' ? 0.5 : 1);
      }
    } else if (alive() === 0) {
      if (!G.cleared) {
        G.cleared = true; G.clearT = 0;
        sfx('waveClear');
        banner(t('clear'), '+' + 50 * G.wave + ' ' + t('bonus'), 2);
        G.score += 50 * G.wave;
        gainCoins(Math.round(Math.ceil(G.wave / 2) * P.greed * (G.mod ? 2 : 1)), P.x, P.y - 40);
      }
      G.clearT += dt;
      if (G.clearT > 2.4 && !G.pickups.length) openUpgrade();
    }
  }

  // =====================================================================
  // Background
  // =====================================================================
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  function setTheme(i) {
    if (i === G.theme) return;
    G.theme = i; G.amb = [];
    buildBg(THEMES[i]);
  }
  function buildBg(th) {
    const b = bg.getContext('2d');
    b.clearRect(0, 0, W, H);
    const bh = GROUND / th.sky.length;
    th.sky.forEach((c, i) => { b.fillStyle = c; b.fillRect(0, Math.floor(i * bh), W, Math.ceil(bh) + 1); });
    let seed = 7;
    const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (th.stars) {
      for (let i = 0; i < 70; i++) {
        b.fillStyle = srand() < 0.3 ? '#f4f4f4' : '#94b0c2';
        b.fillRect((srand() * W) | 0, (srand() * 90) | 0, 1, 1);
      }
    }
    if (th.moon) {
      for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
        if (dx * dx + dy * dy > 144) continue;
        const crater = (dx + 3) * (dx + 3) + (dy - 2) * (dy - 2) < 10 || (dx - 5) * (dx - 5) + (dy + 4) * (dy + 4) < 5;
        b.globalAlpha = crater ? 0.7 : 1;
        b.fillStyle = th.moon;
        b.fillRect(250 + dx, 34 + dy, 1, 1);
      }
      b.globalAlpha = 1;
    } else {
      // Glowing horizon
      const g = b.createLinearGradient(0, GROUND - 70, 0, GROUND);
      g.addColorStop(0, 'rgba(239,125,87,0)'); g.addColorStop(1, 'rgba(239,125,87,0.35)');
      b.fillStyle = g; b.fillRect(0, GROUND - 70, W, 70);
    }
    const put = (name, x, y) => {
      const s = sprites[name];
      if (!s || !s.anims.idle) return false;
      b.drawImage(s.anims.idle[0][0], Math.round(x - s.w / 2), Math.round(y - s.h));
      return true;
    };
    if (th.mountains) {
      if (sprites.mountain) for (let x = 10; x < W + 64; x += 52) put('mountain', x, GROUND - 22);
      else {
        b.fillStyle = '#29366f';
        for (let x = -20; x < W + 40; x += 60) { b.beginPath(); b.moveTo(x, GROUND - 20); b.lineTo(x + 32, GROUND - 60); b.lineTo(x + 64, GROUND - 20); b.fill(); }
      }
      if (th.tint) { b.fillStyle = th.tint; b.fillRect(0, 0, W, GROUND); }
    }
    b.fillStyle = 'rgba(26,28,44,0.35)'; b.fillRect(0, 0, W, GROUND);
    for (const [name, xs] of th.props) {
      for (const x of xs) {
        if (!put(name, x, GROUND)) { b.fillStyle = '#1e3a35'; b.fillRect(x - 6, GROUND - 30, 12, 30); }
      }
    }
    if (th.pillars) {
      for (const x of [44, 276]) {
        for (let y = GROUND; y > GROUND - 48; y -= 16) if (!put('stone', x, y)) { b.fillStyle = '#566c86'; b.fillRect(x - 8, y - 16, 16, 16); }
        b.fillStyle = '#1a1c2c'; b.fillRect(x - 9, GROUND - 49, 18, 2);
      }
    }
    const gs = sprites[th.ground] || sprites.ground;
    for (let x = 0; x < W; x += 16) {
      if (gs) {
        const tile = gs.anims.idle[0][0];
        b.drawImage(tile, x, GROUND);
        b.drawImage(tile, 0, 8, 16, 8, x, GROUND + 16, 16, 8);
        b.drawImage(tile, 0, 8, 16, 8, x, GROUND + 24, 16, 8);
      } else {
        b.fillStyle = th.fill[0]; b.fillRect(x, GROUND, 16, 3);
        b.fillStyle = th.fill[1]; b.fillRect(x, GROUND + 3, 16, H - GROUND);
      }
    }
  }

  // =====================================================================
  // Render
  // =====================================================================
  function playerAnim(p) {
    switch (p.state) {
      case 'idle': return ['idle', G.time * 3];
      case 'run': return ['run', G.time * 10];
      case 'jump': return ['jump', 0];
      case 'attack': return ['attack', Math.min(2, Math.floor(p.t / 0.07))];
      case 'block': return ['block', 0];
      case 'hurt': return ['hurt', 0];
      case 'dead': return ['dead', 0];
      case 'special': return ['special', p.t * 8];
      case 'dash': return ['run', 1];
      default: return ['idle', 0];
    }
  }
  function enemyAnim(e) {
    const n = animLen(e.type, 'attack');
    if (e.under && e.state !== 'dead') return [hasAnim(e.type, 'burrow') ? 'burrow' : 'idle', G.time * 6];
    if ((e.T.shield || e.T.parry) && e.blockT > 0 && hasAnim(e.type, 'block')) return ['block', 0];
    switch (e.state) {
      case 'move':
        if (e.T.fly || e.type === 'slimeking') return ['move', G.time * 6 + e.phase];
        return [e.vx ? 'move' : 'idle', G.time * (e.vx ? 8 : 3) + e.phase];
      case 'windup':
        if (e.type === 'mage' || (e.type === 'dragon' && e.action === 'rain') || (e.T.ai === 'lobber' && hasAnim(e.type, 'cast'))) return ['cast', e.t * 8];
        return ['attack', 0];
      case 'strike': return ['attack', Math.min(1, n - 1)];
      case 'recover': return e.type === 'dragon' || e.type === 'sandworm' ? ['idle', G.time * 3] : ['attack', n - 1];
      case 'hurt': return ['hurt', 0];
      case 'dead': return ['dead', 0];
      case 'cast': return [hasAnim(e.type, 'cast') ? 'cast' : 'attack', e.t * 8];
      default: return ['idle', 0];
    }
  }

  function bar(x, y, w, h, ratio, col, back = '#333c57') {
    ctx.fillStyle = '#1a1c2c'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = back; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col; ctx.fillRect(x, y, Math.round(w * clamp(ratio, 0, 1)), h);
  }

  function drawWorld() {
    ctx.drawImage(bg, 0, 0);
    const th = THEMES[Math.max(0, G.theme)];
    if (th.pillars) {
      for (const x of [44, 276]) {
        const fl = Math.sin(G.time * 13 + x) * 2;
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = G.theme === 1 ? '#a7f070' : G.theme === 6 ? '#73eff7' : '#ffcd75';
        ctx.beginPath(); ctx.arc(x, GROUND - 58, 18 + fl, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        drawSpr('torch', 'idle', G.time * 6 + x, x, GROUND - 48);
      }
    }
    for (const a of G.amb) { ctx.fillStyle = a.col; ctx.fillRect(Math.round(a.x), Math.round(a.y), 1, 1); }
    for (const k of G.pickups) {
      if (k.t > 8 && Math.floor(k.t * 10) % 2) continue;
      drawSpr(k.kind, 'idle', k.t * 10, k.x, k.y);
    }
    const es = G.enemies.slice().sort((a, b) => (a.state === 'dead' ? 0 : 1) - (b.state === 'dead' ? 0 : 1));
    for (const e of es) {
      const [an, idx] = enemyAnim(e);
      let alpha = e.state === 'dead' ? clamp(1.1 - e.deadT, 0, 1) : 1;
      if (e.phasing && !e.under) alpha = 0.3;
      else if (e.T.ghost) alpha = 0.8;
      const shakeX = e.state === 'windup' ? (Math.floor(e.t * 30) % 2 ? 1 : -1) : 0;
      const flip = e.face < 0;
      if ((e.elite || e.armorT > 0) && e.state !== 'dead') {
        ctx.globalAlpha = e.armorT > 0 ? 0.6 + Math.sin(G.time * 30) * 0.3 : 0.55 + Math.sin(G.time * 8) * 0.2;
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) drawSpr(look(e.type), an, idx, e.x + shakeX + ox, e.y + oy, flip, true, ctx.globalAlpha);
        ctx.globalAlpha = 1;
      }
      if (e.enraged && Math.random() < 0.3) G.parts.push({ x: e.x + rand(-10, 10), y: e.y - rand(0, e.T.bh), vx: 0, vy: -30, life: 0.4, max: 0.4, col: '#ef7d57', s: 1, grav: 0 });
      drawSpr(look(e.type), an, idx, e.x + shakeX, e.y, flip, e.flash > 0, alpha);
      if (e.tongue > 0) {
        const mx = e.x + e.face * 14;
        ctx.fillStyle = '#b13e53'; ctx.fillRect(Math.round(e.face > 0 ? mx : mx - e.tongue), Math.round(e.y - 15), Math.round(e.tongue), 2);
        if (sprites.tongue) drawSpr('tongue', 'idle', 0, mx + e.face * e.tongue, e.y - 12, e.face < 0);
      }
      if (e.slowT > 0 && e.state !== 'dead' && Math.random() < 0.2) G.parts.push({ x: e.x + rand(-5, 5), y: e.y - rand(0, e.T.bh), vx: 0, vy: 8, life: 0.4, max: 0.4, col: '#73eff7', s: 1, grav: 0 });
      if (e.elite && e.state !== 'dead') drawSpr('elite', 'idle', 0, e.x, e.y - e.T.bh - 6);
      if (!e.T.boss && e.type !== 'dummy' && e.state !== 'dead' && !e.under && e.hp < e.maxHp) {
        bar(Math.round(e.x - 7), Math.round(e.y - e.T.bh - (e.elite ? 15 : 5)), 14, 2, e.hp / e.maxHp, e.elite ? '#ffcd75' : '#ef7d57');
      }
    }
    if (P && !G.lobby) {
      for (const g of G.ghosts) drawSpr('knight', 'run', 1, g.x, g.y, g.flip, true, g.life * 2);
      const blink = P.inv > 0 && P.state !== 'dash' && P.state !== 'special' && P.state !== 'dead' && Math.floor(P.inv * 20) % 2;
      if (!blink) {
        const [an, idx] = playerAnim(P);
        drawSpr(look('knight'), an, idx, P.x, P.y, P.face < 0, P.flash > 0);
      }
      if (P.state === 'special') {
        ctx.globalAlpha = 0.25 + Math.sin(G.time * 40) * 0.1;
        ctx.fillStyle = '#ffcd75';
        ctx.beginPath(); ctx.arc(P.x, P.y - 12, 10 + P.t * 40, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    for (const f of G.projs) {
      if (f.t < 0) {
        // warning marker before a lightning strike
        if (f.kind === 'bolt' && f.t > -1.4 && Math.floor(G.time * 16) % 2) {
          ctx.fillStyle = '#ef7d57'; ctx.fillRect(Math.round(f.x - 6), GROUND - 2, 12, 2);
          ctx.globalAlpha = 0.3; ctx.fillStyle = '#73eff7'; ctx.fillRect(Math.round(f.x - 1), 0, 2, GROUND); ctx.globalAlpha = 1;
        }
        continue;
      }
      if (f.kind === 'bolt' && !sprites.bolt) { ctx.fillStyle = '#f4f4f4'; ctx.fillRect(Math.round(f.x - 2), 0, 4, GROUND); continue; }
      const s = sprites[f.kind], h = s ? s.h : 8;
      drawSpr(f.kind, 'idle', f.t * 12, f.x, f.y + h / 2, f.vx < 0 || (f.vx === 0 && f.vy < 0), false);
      if (!f.hostile) { ctx.globalAlpha = 0.45; ctx.fillStyle = '#73eff7'; ctx.fillRect(Math.round(f.x - 5), Math.round(f.y - 5), 10, 10); ctx.globalAlpha = 1; }
    }
    for (const f of G.fx) drawSpr(f.name, 'idle', f.t * f.fps, f.x, f.y, f.flip);
    for (const b of G.bolts) {
      ctx.globalAlpha = clamp(b.life * 5, 0, 1); ctx.fillStyle = Math.random() < 0.5 ? '#f4f4f4' : '#73eff7';
      const n = 8;
      for (let i = 0; i <= n; i++) {
        const x = b.x1 + (b.x2 - b.x1) * (i / n) + (i % n ? rand(-3, 3) : 0), y = b.y1 + (b.y2 - b.y1) * (i / n) + (i % n ? rand(-3, 3) : 0);
        ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    for (const p of G.parts) {
      ctx.globalAlpha = clamp((p.life / p.max) * 1.5, 0, 1);
      ctx.fillStyle = p.col;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }
    ctx.globalAlpha = 1;
    for (const n of G.nums) text(n.t, n.x, n.y, 1, n.col, 'center');
  }

  function drawUltiBar() {
    const w = 100, x = Math.round(W / 2 - w / 2), y = H - 9, full = P.energy >= 100;
    const label = t('ulti') + (touchUI ? '' : ' [Q]');
    ctx.fillStyle = 'rgba(13,14,23,0.55)';
    ctx.fillRect(x - 14, y - 10, w + 18, 17);
    drawSpr('ulti', 'idle', 0, x - 7, y + 6);
    text(label, x, y - 8, 1, full ? '#ffcd75' : '#94b0c2');
    if (full) text(t('ultiReady'), x + w, y - 8, 1, Math.floor(G.time * 6) % 2 ? '#ffcd75' : '#f4f4f4', 'right');
    const col = full ? (Math.floor(G.time * 8) % 2 ? '#ffcd75' : '#73eff7') : '#41a6f6';
    bar(x, y, w, 5, P.energy / 100, col);
    ctx.fillStyle = '#1a1c2c';
    for (let i = 1; i < 10; i++) ctx.fillRect(x + i * 10, y, 1, 5);
    if (full && Math.random() < 0.5) G.parts.push({ x: x + rand(0, w), y: y, vx: 0, vy: -20, life: 0.4, max: 0.4, col: '#ffcd75', s: 1, grav: 0 });
  }

  function drawHud() {
    drawSpr('heart', 'idle', 0, 8, 12);
    bar(15, 5, 64, 5, P.hp / P.maxHp, P.hp < P.maxHp * 0.3 && Math.floor(G.time * 4) % 2 ? '#f4f4f4' : '#b13e53');
    text(Math.ceil(P.hp) + '/' + P.maxHp, 82, 5, 1, '#f4f4f4');
    if (G.combo >= 3) {
      text(G.combo + ' ' + t('combo'), 5, 15, G.comboT > 1.6 ? 2 : 1, '#ffcd75');
      text('X' + comboMult().toFixed(2), 5, G.comboT > 1.6 ? 27 : 22, 1, '#ef7d57');
    }
    drawUltiBar();
    if (G.state === 'tutorial' || (G.state === 'pause' && G.prev === 'tutorial')) return;
    text(t('wave') + ' ' + G.wave, W / 2, 4, 1, '#f4f4f4', 'center');
    text(G.score, W - 4, 5, 1, '#f4f4f4', 'right');
    drawSpr('coin', 'idle', G.time * 8, W - 8, 21);
    text(shop.coins, W - 15, 14, 1, '#ffcd75', 'right');
    const boss = G.enemies.find((e) => e.T.boss && e.state !== 'dead');
    if (boss) {
      text(boss.T.name[LI()], W / 2, 12, 1, boss.enraged ? '#ef7d57' : '#f4f4f4', 'center');
      bar(W / 2 - 70, 19, 140, 4, boss.hp / boss.maxHp, boss.enraged ? '#ef7d57' : '#b13e53');
    }
    if (isMuted()) text(t('mute'), 4, H - 8, 1, '#94b0c2');
  }

  function drawBanner() {
    const b = G.banner;
    if (!b) return;
    const k = b.time < 0.25 ? b.time / 0.25 : b.time > b.dur - 0.3 ? (b.dur - b.time) / 0.3 : 1;
    ctx.globalAlpha = clamp(k, 0, 1) * 0.6;
    ctx.fillStyle = '#1a1c2c';
    ctx.fillRect(0, 56, W, 34);
    ctx.globalAlpha = clamp(k, 0, 1);
    const sc = textW(b.t, 3) > W - 10 ? 2 : 3;
    text(b.t, W / 2, sc === 3 ? 61 : 63, sc, '#ffcd75', 'center');
    if (b.sub) text(b.sub, W / 2, 80, 1, '#f4f4f4', 'center');
    ctx.globalAlpha = 1;
  }

  function dim(a = 0.6) {
    ctx.fillStyle = `rgba(13,14,23,${a})`;
    ctx.fillRect(0, 0, W, H);
  }
  // ---------- Pixel-UI ----------
  // 9-slice: corners stay, edges and center stretch
  function nine(name, frame, x, y, w, h, c) {
    const s = sprites[name];
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (!s || !s.anims.idle) return false;
    const img = s.anims.idle[Math.min(frame, s.anims.idle.length - 1)][0];
    const sw = s.w, sh = s.h, mw = sw - 2 * c, mh = sh - 2 * c, dw = w - 2 * c, dh = h - 2 * c;
    ctx.drawImage(img, 0, 0, c, c, x, y, c, c);
    ctx.drawImage(img, sw - c, 0, c, c, x + w - c, y, c, c);
    ctx.drawImage(img, 0, sh - c, c, c, x, y + h - c, c, c);
    ctx.drawImage(img, sw - c, sh - c, c, c, x + w - c, y + h - c, c, c);
    if (dw > 0) {
      ctx.drawImage(img, c, 0, mw, c, x + c, y, dw, c);
      ctx.drawImage(img, c, sh - c, mw, c, x + c, y + h - c, dw, c);
    }
    if (dh > 0) {
      ctx.drawImage(img, 0, c, c, mh, x, y + c, c, dh);
      ctx.drawImage(img, sw - c, c, c, mh, x + w - c, y + c, c, dh);
    }
    if (dw > 0 && dh > 0) ctx.drawImage(img, c, c, mw, mh, x + c, y + c, dw, dh);
    return true;
  }
  function panel(x, y, w, h) {
    if (nine('ui_panel', 0, x, y, w, h, 8)) return;
    ctx.fillStyle = '#1a1c2c'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#566c86'; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
  const icon = (name, x, y) => { if (sprites[name]) drawSpr(name, 'idle', 0, x, y); };
  function cursorAt(x, y) {
    const bx = x + Math.round(Math.sin(G.time * 8));
    if (sprites.cursor) drawSpr('cursor', 'idle', 0, bx, y);
    else text('>', bx, y - 6, 1, '#ffcd75');
  }
  function button(r, item, sel) {
    const dis = item.disabled;
    sel = sel && !G.under;
    if (!nine('ui_button', dis ? 2 : sel ? 1 : 0, r.x, r.y, r.w, r.h, 5)) {
      ctx.fillStyle = dis ? '#333c57' : sel ? '#3b5dc9' : '#29366f'; ctx.fillRect(r.x, r.y, r.w, r.h);
      if (sel) { ctx.strokeStyle = '#ffcd75'; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); }
    }
    const ty = r.y + Math.round((r.h - 5) / 2), hasIcon = item.icon && sprites[item.icon];
    const col = dis ? '#566c86' : sel ? '#ffcd75' : '#f4f4f4';
    let tx = r.x + 7;
    if (item.center) {
      const cw = (hasIcon ? 11 : 0) + textW(item.label.toUpperCase(), 1);
      tx = Math.round(r.x + (r.w - cw) / 2) + (hasIcon ? 11 : 0);
      if (hasIcon) icon(item.icon, tx - 7, r.y + Math.round(r.h / 2) + 4);
    } else if (hasIcon) {
      icon(item.icon, r.x + 9, r.y + Math.round(r.h / 2) + 4);
      tx = r.x + 17;
    }
    text(item.label, tx, ty, 1, col);
    if (item.sub) text(item.sub, r.x + r.w - 6, ty, 1, sel ? '#f4f4f4' : '#94b0c2', 'right');
    if (item.badge) text(item.badge, r.x + r.w - 6, ty, 1, '#a7f070', 'right');
    if (sel && !dis) cursorAt(r.x - 6, r.y + Math.round(r.h / 2) + 4);
  }
  const drawButtons = (items, rects) => items.forEach((it, i) => button(rects[i], it, i === G.sel));

  // ---------- Lobby: knight at the campfire ----------
  const FIRE_X = 192;
  function drawLobby() {
    const gy = GROUND, fl = Math.sin(G.time * 11) * 2 + Math.sin(G.time * 7.3) * 1.5;
    ctx.fillStyle = '#ffcd75';
    ctx.globalAlpha = 0.1; ctx.beginPath(); ctx.arc(FIRE_X, gy - 6, 46 + fl, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.12; ctx.beginPath(); ctx.arc(FIRE_X, gy - 6, 26 + fl, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    if (sprites.tent) drawSpr('tent', 'idle', 0, 246, gy);
    if (sprites.logseat) drawSpr('logseat', 'idle', 0, 216, gy);
    drawSpr(look('knight'), hasAnim('knight', 'sit') ? 'sit' : 'idle', G.time * 1.5, 216, gy, true);
    if (sprites.campfire) drawSpr('campfire', 'idle', G.time * 8, FIRE_X, gy);
    else { ctx.fillStyle = '#ef7d57'; ctx.fillRect(FIRE_X - 3, gy - 6, 6, 6); }
    if (Math.random() < 0.35) {
      G.parts.push({ x: FIRE_X + rand(-3, 3), y: gy - 8, vx: rand(-6, 6), vy: rand(-40, -18), life: rand(0.6, 1.2), max: 1.2, col: Math.random() < 0.5 ? '#ffcd75' : '#ef7d57', s: 1, grav: 0 });
    }
  }

  function drawLogo(cx, bottom) {
    if (sprites.logo) drawSpr('logo', 'idle', Math.floor(G.time * 0.8), cx, bottom);
    else text('PIXEL FIGHTER', cx, bottom - 28, 3, '#ffcd75', 'center', '#5d275d');
  }

  function drawLang() {
    dim(0.35);
    drawLogo(W / 2, 58);
    text('SPRACHE WÄHLEN / CHOOSE LANGUAGE', W / 2, 60, 1, '#f4f4f4', 'center');
    ['DEUTSCH', 'ENGLISH'].forEach((s, i) => {
      const r = langRects()[i], sel = G.langSel === i;
      if (!nine('ui_button', sel ? 1 : 0, r.x, r.y, r.w, r.h, 5)) {
        ctx.fillStyle = sel ? '#3b5dc9' : '#333c57'; ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      text(s, r.x + r.w / 2, r.y + 12, 2, sel ? '#ffcd75' : '#f4f4f4', 'center');
      if (sel) cursorAt(r.x - 6, r.y + r.h / 2 + 4);
    });
    text(DEVICE.touch ? 'TIPPEN / TAP' : '< >  ENTER / KLICK / CLICK', W / 2, 112, 1, '#94b0c2', 'center');
  }

  function drawConsent() {
    dim(0.5);
    const x = 26, y = 22, w = W - 52, h = 136;
    panel(x, y, w, h);
    icon('icon_save', W / 2 - textW(t('c_title'), 2) / 2 - 8, y + 20);
    text(t('c_title'), W / 2 + 4, y + 10, 2, '#ffcd75', 'center');
    const lines = wrap(t('c_text'), 62);
    lines.forEach((l, i) => text(l, W / 2, y + 30 + i * 9, 1, '#f4f4f4', 'center'));
    wrap(t('c_note'), 62).forEach((l, i) => text(l, W / 2, y + 34 + (lines.length + i) * 9, 1, '#94b0c2', 'center'));
    const items = consentItems();
    drawButtons(items, rowRects(items, CONSENT_Y, 110));
  }

  function drawMainMenu() {
    drawLogo(MAIN.x + MAIN.w / 2, MAIN.y - 2);
    const items = mainItems(), rects = mainRects(items);
    panel(MAIN.x, MAIN.y, MAIN.w, items.length * 19 + 10);
    drawButtons(items, rects);
    ctx.fillStyle = 'rgba(13,14,23,0.78)'; ctx.fillRect(0, H - 12, W, 12);
    icon('coin', 7, H - 2);
    text(t('record') + ': ' + G.hi, 14, H - 9, 1, '#ffcd75');
    const st = Save.consent ? t('saveOn') : t('saveOff');
    text(st, W - 6, H - 9, 1, Save.consent ? '#a7f070' : '#94b0c2', 'right');
    icon('icon_save', W - 12 - textW(st, 1), H - 2);
  }

  function drawSettings() {
    panel(SET.x, SET.y, SET.w, SET.h);
    icon('icon_settings', W / 2 - textW(t('settings'), 2) / 2 - 8, SET.y + 18);
    text(t('settings'), W / 2 + 4, SET.y + 8, 2, '#ffcd75', 'center');
    const rows = settingsRows(), rects = settingsRects(rows);
    rows.forEach((row, i) => {
      const r = rects[i], sel = i === G.sel && !G.under, dis = row.disabled;
      if (sel) { ctx.fillStyle = 'rgba(59,93,201,0.55)'; ctx.fillRect(r.x, r.y, r.w, r.h); cursorAt(r.x - 5, r.y + 10); }
      icon(row.icon, r.x + 7, r.y + 10);
      text(row.label, r.x + 15, r.y + 4, 1, dis ? '#566c86' : sel ? '#ffcd75' : '#f4f4f4');
      const vb = valueBox(r);
      if (row.slider !== undefined) {
        const sb = sliderBox(r);
        if (sprites.icon_arrowL) { icon('icon_arrowL', vb.x + 4, r.y + 10); icon('icon_arrowR', sb.x + sb.w + 8, r.y + 10); }
        ctx.fillStyle = '#1a1c2c'; ctx.fillRect(sb.x - 1, sb.y - 1, sb.w + 2, sb.h + 2);
        ctx.fillStyle = '#333c57'; ctx.fillRect(sb.x, sb.y, sb.w, sb.h);
        ctx.fillStyle = sel ? '#73eff7' : '#41a6f6'; ctx.fillRect(sb.x, sb.y, Math.round((sb.w * row.slider) / 10), sb.h);
        const kx = sb.x + Math.round((sb.w * row.slider) / 10);
        if (sprites.ui_knob) drawSpr('ui_knob', 'idle', 0, kx, sb.y + sb.h + 1);
        else { ctx.fillStyle = '#f4f4f4'; ctx.fillRect(kx - 1, sb.y - 1, 3, sb.h + 2); }
        text(String(row.slider), vb.x + vb.w - 2, r.y + 4, 1, '#f4f4f4', 'right');
      } else if (row.value !== undefined) {
        const cx = vb.x + vb.w / 2;
        if (sprites.icon_arrowL) { icon('icon_arrowL', vb.x + 4, r.y + 10); icon('icon_arrowR', vb.x + vb.w - 4, r.y + 10); }
        else { text('<', vb.x + 2, r.y + 4, 1, '#94b0c2'); text('>', vb.x + vb.w - 2, r.y + 4, 1, '#94b0c2', 'right'); }
        text(row.value, cx, r.y + 4, 1, sel ? '#ffcd75' : '#c2c3c7', 'center');
      }
    });
    text(touchUI ? t('s_hintT') : t('s_hint'), W / 2, SET.y + SET.h + 2, 1, '#94b0c2', 'center');
  }

  function drawDialog() {
    dim(0.5);
    const lines = wrap(G.dlg.text, 46), w = 210, h = 26 + lines.length * 9 + 24, x = W / 2 - w / 2, y = DLG_Y + 22 - h;
    panel(x, y, w, h);
    text(t('sure'), W / 2, y + 9, 1, '#ffcd75', 'center');
    lines.forEach((l, i) => text(l, W / 2, y + 21 + i * 9, 1, '#f4f4f4', 'center'));
    const items = dlgItems();
    drawButtons(items, rowRects(items, DLG_Y, 80));
  }

  function drawPause() {
    dim(0.55);
    const items = pauseItems();
    panel(W / 2 - 84, 36, 168, PAUSE_Y - 36 + items.length * 19 + 11);
    text(t('pause'), W / 2, 48, 3, '#f4f4f4', 'center');
    drawButtons(items, colRects(items, PAUSE_Y));
  }

  function drawTutorial() {
    const tu = G.tut, s = TUT[tu.step];
    if (s === 'done') {
      dim(0.4);
      text(t('tut_done'), W / 2, 60, 3, '#a7f070', 'center');
      text(t('tut_done2'), W / 2, 84, 1, '#f4f4f4', 'center');
      return;
    }
    const lines = wrap(t('tut_' + s, ctl(s)), 72);
    const extra = s === 'block' ? wrap(t('tut_block2'), 72) : s === 'ulti' ? wrap(t('tut_ulti2'), 72) : [];
    const h = 20 + (lines.length + extra.length) * 8;
    ctx.fillStyle = 'rgba(13,14,23,0.78)'; ctx.fillRect(10, 22, W - 20, h);
    ctx.fillStyle = tu.okT > 0 ? '#a7f070' : '#ffcd75'; ctx.fillRect(10, 22, 2, h);
    text(t('tut') + ' ' + (tu.step + 1) + '/' + (TUT.length - 1), 16, 26, 1, '#ffcd75');
    const need = TUT_NEED[s];
    if (need) for (let i = 0; i < need; i++) { ctx.fillStyle = i < tu.n || tu.okT > 0 ? '#a7f070' : '#333c57'; ctx.fillRect(W - 18 - i * 7, 26, 5, 5); }
    lines.forEach((l, i) => text(l, 16, 36 + i * 8, 1, tu.okT > 0 ? '#a7f070' : '#f4f4f4'));
    extra.forEach((l, i) => text(l, 16, 36 + (lines.length + i) * 8, 1, '#73eff7'));
    if (tu.okT > 0) text(t('ok'), W / 2, 22 + h + 6, 2, '#a7f070', 'center');
    text(touchUI ? t('tut_skipT') : t('tut_skipK'), W - 4, H - 22, 1, '#94b0c2', 'right');
  }

  function drawUpgrade() {
    dim(0.65);
    text(t('pickT'), W / 2, 20, 2, '#ffcd75', 'center');
    const li = LI();
    G.choices.forEach((u, i) => {
      const r = cardRect(i), sel = i === G.sel, y = r.y - (sel ? 3 : 0);
      ctx.fillStyle = '#1a1c2c'; ctx.fillRect(r.x - 1, y - 1, r.w + 2, r.h + 2);
      ctx.fillStyle = sel ? '#3b5dc9' : '#333c57'; ctx.fillRect(r.x, y, r.w, r.h);
      if (sel) { ctx.strokeStyle = '#ffcd75'; ctx.lineWidth = 1; ctx.strokeRect(r.x + 0.5, y + 0.5, r.w - 1, r.h - 1); }
      const ra = RARITY[u.r || 0];
      ctx.fillStyle = ra.col; ctx.fillRect(r.x, y, r.w, 3);
      text(String(i + 1), r.x + r.w / 2, y + 7, 2, sel ? '#ffcd75' : '#94b0c2', 'center');
      text(ra.n[li], r.x + r.w / 2, y + 20, 1, ra.col, 'center');
      text(u.n[li], r.x + r.w / 2, y + 30, 1, '#f4f4f4', 'center');
      u.d[li].forEach((d, j) => text(d, r.x + r.w / 2, y + 44 + j * 9, 1, '#a7f070', 'center'));
    });
    const c = rerollCost(), can = shop.coins >= c;
    const hov = G.mouse && inRect(G.mouse, REROLL);
    button(REROLL, { label: t('reroll') + (touchUI ? '' : ' [R]'), disabled: !can, center: true }, hov && can);
    text(c, REROLL.x + REROLL.w - 14, REROLL.y + 5, 1, can ? '#ffcd75' : '#566c86', 'right');
    icon('coin', REROLL.x + REROLL.w - 7, REROLL.y + 12);
    text(touchUI ? t('pickT2') : t('pickK'), W / 2, 36, 1, '#94b0c2', 'center');
  }

  function drawOver() {
    dim(0.6);
    text(t('over'), W / 2, 34, 4, '#b13e53', 'center', '#1a1c2c');
    text(t('score') + ': ' + G.score, W / 2, 66, 2, '#ffcd75', 'center');
    text(t('wave') + ' ' + G.wave + '   ' + t('kills') + ': ' + G.kills, W / 2, 86, 1, '#f4f4f4', 'center');
    if (G.newHi) text(t('rec'), W / 2, 98, 1, '#a7f070', 'center');
    else text(t('best') + ': ' + G.hi, W / 2, 98, 1, '#94b0c2', 'center');
    icon('coin', W / 2 - textW('+' + P.runCoins + ' ' + t('coins'), 1) / 2 - 7, 115);
    text('+' + P.runCoins + ' ' + t('coins'), W / 2 + 3, 108, 1, '#ffcd75', 'center');
    if (G.overT > 1) { const items = overItems(); drawButtons(items, colRects(items, OVER_Y)); }
  }

  // ---------- Shop drawing ----------
  function drawScaled(name, anim, idx, cx, bottom, sc, flip) {
    const s = sprites[name];
    const fr = s && (s.anims[anim] || s.anims.idle);
    if (!fr || !fr.length) return;
    const f = fr[Math.floor(idx) % fr.length][flip ? 1 : 0];
    const w = Math.round(s.w * sc), h = Math.round(s.h * sc);
    ctx.drawImage(f, Math.round(cx - w / 2), Math.round(bottom - h), w, h);
  }
  const fitScale = (name, mw, mh) => {
    const s = sprites[name];
    if (!s) return 1;
    const k = Math.min(mw / s.w, mh / s.h);
    return k >= 1 ? Math.floor(k) : k;
  };
  function itemSprite(item) {
    if (item.kind === 'skin') return skinSprite(item.skin.target, item.skin.id);
    if (item.kind === 'pack') { const k = SKINS.find((s) => s.pack === item.pack.id && s.target === 'knight'); return k ? skinSprite('knight', k.id) : 'knight'; }
    return 'knight';
  }
  function itemStatus(item) {
    if (item.kind === 'default') return { owned: true, eq: !shop.equip.knight };
    if (item.kind === 'skin') return { owned: shop.owned.has(item.skin.id), eq: shop.equip[item.skin.target] === item.skin.id, price: item.skin.price };
    const st = packState(item.pack);
    return { owned: st.price === 0, eq: st.allEq, price: st.price };
  }
  function drawShopCard(r, item, sel) {
    const pk = item.kind === 'pack' ? item.pack : item.kind === 'skin' ? PACK[item.skin.pack] : null;
    const st = itemStatus(item);
    ctx.fillStyle = '#0d0e17'; ctx.fillRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2);
    ctx.fillStyle = st.owned ? '#29244a' : '#1a1c2c'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = pk ? pk.color : '#94b0c2'; ctx.fillRect(r.x, r.y, r.w, 2);
    if (sel) { ctx.strokeStyle = '#ffcd75'; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); }
    const name = itemSprite(item);
    drawScaled(name, 'idle', G.time * 3 + r.x, r.x + r.w / 2, r.y + 42, fitScale(name, r.w - 6, 36));
    const fy = r.y + 46;
    if (st.eq) text(t('active'), r.x + r.w / 2, fy, 1, '#a7f070', 'center');
    else if (st.owned) text(t('owned'), r.x + r.w / 2, fy, 1, '#94b0c2', 'center');
    else {
      const can = shop.coins >= st.price;
      text(st.price, r.x + r.w / 2 + 4, fy, 1, can ? '#ffcd75' : '#b13e53', 'center');
      icon('coin', r.x + r.w / 2 - textW(String(st.price), 1) / 2 - 3, fy + 7);
    }
  }
  function drawShop() {
    dim(0.6);
    const S = G.shopUI, li = LI(), items = shopItems(TABS[S.tab]);
    const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
    const onPage = items.slice(S.page * PER_PAGE, S.page * PER_PAGE + PER_PAGE);
    const cur = onPage[S.sel];
    // Header
    button(SHOP_BACK, { label: t('back'), icon: 'icon_back' }, G.mouse && inRect(G.mouse, SHOP_BACK));
    text(t('shop'), 106, 4, 2, '#ffcd75', 'center');
    drawSpr('coin', 'idle', G.time * 8, W - 8, 15);
    text(shop.coins, W - 15, 7, 1, '#ffcd75', 'right');
    // Tabs
    TABS.forEach((tb, i) => {
      const r = shopTab(i), on = i === S.tab;
      if (!nine('ui_button', on ? 1 : 0, r.x, r.y, r.w, r.h, 5)) { ctx.fillStyle = on ? '#3b5dc9' : '#29366f'; ctx.fillRect(r.x, r.y, r.w, r.h); }
      text(t('tab_' + tb), r.x + r.w / 2, r.y + 4, 1, on ? '#ffcd75' : '#f4f4f4', 'center');
    });
    // Grid
    onPage.forEach((it, i) => drawShopCard(shopCard(i), it, i === S.sel && !G.under));
    if (pages > 1) {
      const pc = (S.page + 1) + '/' + pages;
      text(pc, 106, 157, 1, '#f4f4f4', 'center');
      if (S.page > 0) { icon('icon_arrowL', PAGER_L.x + 8, PAGER_L.y + 10); if (!sprites.icon_arrowL) text('<', PAGER_L.x + 6, PAGER_L.y + 3, 1, '#ffcd75'); }
      if (S.page < pages - 1) { icon('icon_arrowR', PAGER_R.x + 8, PAGER_R.y + 10); if (!sprites.icon_arrowR) text('>', PAGER_R.x + 6, PAGER_R.y + 3, 1, '#ffcd75'); }
    }
    // Detail panel
    const D = SHOP_DETAIL;
    panel(D.x, D.y, D.w, D.h);
    if (cur) {
      const st = itemStatus(cur);
      let title, sub, subCol = '#94b0c2', info = '';
      if (cur.kind === 'pack') {
        const ps = packState(cur.pack);
        title = packName(cur.pack); sub = t('pack'); subCol = cur.pack.color;
        info = t('ownedOf', ps.owned.length, ps.list.length);
        // Preview: knight + two enemies of the pack
        const show = ['knight', 'skeleton', 'slime'].map((tg) => SKINS.find((s) => s.pack === cur.pack.id && s.target === tg)).filter(Boolean);
        show.forEach((s, i) => drawScaled(skinSprite(s.target, s.id), 'idle', G.time * 3 + i, D.x + 22 + i * 30, D.y + 88, s.target === 'knight' ? 1.5 : 1, i > 0));
      } else {
        const name = itemSprite(cur);
        drawScaled(name, cur.kind === 'skin' && hasAnim(cur.skin.target, 'move') ? 'move' : 'idle', G.time * 6, D.x + D.w / 2, D.y + 88, fitScale(name, D.w - 12, 58), false);
        if (cur.kind === 'skin') { title = skinName(cur.skin); sub = packName(PACK[cur.skin.pack]) + ' - ' + targetName(cur.skin.target); subCol = PACK[cur.skin.pack].color; }
        else { title = t('original'); sub = targetName('knight'); }
      }
      text(title, D.x + D.w / 2, D.y + 9, 1, '#f4f4f4', 'center');
      wrap(sub, 24).forEach((l, i) => text(l, D.x + D.w / 2, D.y + 18 + i * 8, 1, subCol, 'center'));
      const sy = D.y + 94;
      if (st.eq) text(t('equipped'), D.x + D.w / 2, sy, 1, '#a7f070', 'center');
      else if (st.owned) text(t('owned'), D.x + D.w / 2, sy, 1, '#94b0c2', 'center');
      else if (cur.kind === 'pack') text(t('discount'), D.x + D.w / 2, sy, 1, '#a7f070', 'center');
      if (info) text(info, D.x + D.w / 2, sy + 9, 1, '#c2c3c7', 'center');
      const acts = shopActions(cur);
      [SHOP_BTN1, SHOP_BTN2].forEach((r, i) => {
        const a = acts[i];
        if (!a) return;
        const can = !a.disabled && (!a.price || shop.coins >= a.price);
        button(r, { label: a.price ? a.label + ' ' + a.price : a.label, disabled: !can, center: true }, (G.mouse && inRect(G.mouse, r)) || (!touchUI && i === 0 && can && !G.mouse));
      });
    }
    if (!Save.consent) text(t('noSave'), 106, 168, 1, '#ef7d57', 'center');
    else text(touchUI ? t('shopHintT') : t('shopHint'), W / 2, 172, 1, '#94b0c2', 'center');
  }

  function drawScreen(st) {
    switch (st) {
      case 'lang': return drawLang();
      case 'consent': return drawConsent();
      case 'menu': return drawMainMenu();
      case 'shop': return drawShop();
      case 'settings':
        if (!G.lobby) drawHud();
        dim(G.lobby ? 0.35 : 0.6);
        return drawSettings();
      case 'confirm':
        G.under = true; drawScreen(G.dlg.from); G.under = false;
        return drawDialog();
    }
    drawHud();
    if (G.state === 'tutorial' || (G.state === 'pause' && G.prev === 'tutorial')) drawTutorial();
    drawBanner();
    if (st === 'pause') drawPause();
    else if (st === 'upgrade') drawUpgrade();
    else if (st === 'over') drawOver();
  }
  function drawToast() {
    const ts = G.toast;
    if (!ts) return;
    const a = ts.time > 1.6 ? (2 - ts.time) / 0.4 : 1;
    ctx.globalAlpha = clamp(a, 0, 1);
    const y = G.state === 'shop' || (G.dlg && G.dlg.from === 'shop' && G.state === 'confirm') ? H - 11 : G.lobby ? H - 24 : 24, w = textW(ts.t, 1) + 18;
    ctx.fillStyle = 'rgba(13,14,23,0.8)'; ctx.fillRect(W - w - 4, y - 2, w, 11);
    icon(ts.icon || 'icon_save', W - w + 2, y + 8);
    text(ts.t, W - 8, y, 1, '#a7f070', 'right');
    ctx.globalAlpha = 1;
  }

  let lastUltiReady = null, lastIngame = null;
  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0d0e17';
    ctx.fillRect(0, 0, W, H);
    if (settings.shake && G.shake > 0.3) ctx.translate(Math.round(rand(-G.shake, G.shake)), Math.round(rand(-G.shake, G.shake)));
    drawWorld();
    if (G.lobby) drawLobby();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (G.flash > 0) { ctx.globalAlpha = Math.min(0.7, G.flash * 1.5); ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    // Show touch buttons only in play so they do not cover menus
    const ingame = G.state === 'play' || G.state === 'tutorial';
    if (ingame !== lastIngame) { lastIngame = ingame; document.body.classList.toggle('ingame', ingame); }
    const ready = !!(P && P.energy >= 100 && ingame);
    if (ready !== lastUltiReady) { lastUltiReady = ready; const b = document.querySelector('[data-k="T_special"]'); if (b) b.classList.toggle('ready', ready); }
    drawScreen(G.state);
    drawToast();
    if (!audioReady && !settings.muted && ['lang', 'consent', 'menu'].includes(G.state)) {
      if (!audioOn()) {
        const hint = touchUI ? t('tapSound') : t('clickSound');
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(G.time * 4);
        icon('icon_music', W - textW(hint, 1) - 12, 11);
        text(hint, W - 5, 4, 1, '#f4f4f4', 'right');
        ctx.globalAlpha = 1;
      } else audioReady = true;
    }
  }

  // =====================================================================
  // Loop
  // =====================================================================
  let last = performance.now(), acc = 0;
  function frame(now) {
    let d = (now - last) / 1000;
    last = now;
    if (d > 0.1) d = 0.1;
    acc += d;
    while (acc >= DT) {
      try { update(DT); } catch (e) { console.error(e); }
      for (const k in pressed) if (!(G.held && (k === 'dash' || k === 'jump' || k === 'special'))) delete pressed[k];
      G.held = false;
      G.click = null;
      acc -= DT;
    }
    try { render(); } catch (e) { console.error(e); }
    requestAnimationFrame(frame);
  }

  // Take over values from older versions (stored only after consent)
  const lg = Save.legacy;
  if (lg.pf_highscore) G.hi = Math.max(G.hi, +lg.pf_highscore || 0);
  if (lg.pf_tut === '1') G.tutDone = true;
  if (!lang) G.langSel = lg.pf_lang ? (lg.pf_lang === 'en' ? 1 : 0) : autoLang === 'de' ? 0 : 1;
  applyAudio();
  wakeAudio(); // if the browser allows audio right away, music starts immediately
  applyDomLang();
  applyTouchUI();
  resetRun();
  setTheme(0);
  // For automated tests
  window.__pf = { G, get P() { return P; }, shop, SKINS, PACKS, packState, openShop, openUpgrade, UPGRADES, sprites, startGame, beginWaves, startTutorial, setTheme, startWave, TYPES, spawnEnemy, setLang, DEVICE, Save, settings, continueRun };
  canvas.focus();
  requestAnimationFrame(frame);
})();
