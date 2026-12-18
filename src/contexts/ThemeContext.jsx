import { createContext, useContext, useEffect, useState } from "react";

// ── PALETTE LIGHT — macOS Liquid Glass ───────────────────────────
const LIGHT = {
  // Sfondi
  bg:           '#e8eaf0',
  surface:      'rgba(255,255,255,0.58)',
  surface2:     'rgba(255,255,255,0.45)',
  surface3:     'rgba(255,255,255,0.40)',
  // Testo
  ink:          '#1a1a1e',
  ink60:        'rgba(26,26,30,0.6)',
  ink40:        'rgba(26,26,30,0.4)',
  muted:        '#7a7a8a',
  // Accenti
  navy:         '#13315C',
  navyLight:    'rgba(19,49,92,0.10)',
  brass:        '#D9C98A',
  // Bordi (vetro)
  border:       'rgba(255,255,255,0.7)',
  borderMd:     'rgba(0,0,0,0.10)',
  borderHeavy:  'rgba(0,0,0,0.18)',
  // Stati
  red:          '#b91c1c',
  redLight:     '#fef2f2',
  green:        '#1a6b3c',
  greenLight:   '#f0fdf4',
  yellow:       '#ff9500',
  yellowLight:  'rgba(255,149,0,0.10)',
  // Input
  inputBg:      'rgba(255,255,255,0.8)',
  inputBorder:  'rgba(0,0,0,0.12)',
  inputText:    '#1a1a1e',
  // Sidebar
  sidebarBg:    '#0E0E0D',
  sidebarText:  'rgba(255,255,255,0.75)',
  sidebarActive:'rgba(255,255,255,0.12)',
  sidebarBorder:'rgba(255,255,255,0.07)',
  sidebarNum:   'rgba(217,201,138,0.65)',
  sidebarMuted: 'rgba(255,255,255,0.2)',
  sidebarHover: 'rgba(255,255,255,0.06)',
  sidebarActiveText: '#ffffff',
  sidebarAccent:'#D9C98A',
  sidebarRule:  'rgba(255,255,255,0.08)',
  mobileHeaderBg: '#0E0E0D',
  mobileHeaderInk: '#FFFFFF',
  // Header
  headerBg:     'rgba(232,234,240,0.75)',
  headerBorder: 'rgba(255,255,255,0.55)',
  // Glass extras
  glassBg:      'rgba(248,249,252,0.98)',
  glassBorder:  'rgba(255,255,255,0.85)',
  glassSheen:   'rgba(255,255,255,0.25)',
  shadow:       'inset 0 1px 0 rgba(255,255,255,0.7), 0 8px 32px rgba(19,49,92,0.08), 0 1px 4px rgba(19,49,92,0.05)',
  shadowMd:     'inset 0 1px 0 rgba(255,255,255,0.7), 0 16px 44px rgba(19,49,92,0.14), 0 2px 8px rgba(19,49,92,0.06)',
  shadowLg:     '0 20px 60px rgba(0,0,0,0.16), 0 4px 16px rgba(0,0,0,0.08)',
  radius:       '18px',
  radiusSm:     '10px',
  radiusLg:     '20px',
  blur:         'blur(20px)',
  blurSm:       'blur(20px) saturate(160%)',
};

// ── PALETTE DARK — macOS Liquid Glass Dark ────────────────────────
const DARK = {
  bg:           '#0f0f14',
  surface:      'rgba(36,40,52,0.58)',
  surface2:     'rgba(46,50,64,0.52)',
  surface3:     'rgba(35,35,45,0.55)',
  ink:          '#f0f0f5',
  ink60:        'rgba(240,240,245,0.6)',
  ink40:        'rgba(240,240,245,0.4)',
  muted:        '#8888a0',
  navy:         '#4a9eff',
  navyLight:    'rgba(74,158,255,0.15)',
  brass:        '#D9C98A',
  border:       'rgba(255,255,255,0.08)',
  borderMd:     'rgba(255,255,255,0.14)',
  borderHeavy:  'rgba(255,255,255,0.24)',
  red:          '#f87171',
  redLight:     'rgba(248,113,113,0.12)',
  green:        '#4ade80',
  greenLight:   'rgba(74,222,128,0.12)',
  yellow:       '#ffd60a',
  yellowLight:  'rgba(255,214,10,0.12)',
  inputBg:      'rgba(60,60,75,0.70)',
  inputBorder:  'rgba(255,255,255,0.12)',
  inputText:    '#f0f0f5',
  sidebarBg:    '#0a0a09',
  sidebarText:  'rgba(255,255,255,0.72)',
  sidebarActive:'rgba(255,255,255,0.10)',
  sidebarBorder:'rgba(255,255,255,0.06)',
  sidebarNum:   'rgba(217,201,138,0.60)',
  sidebarMuted: 'rgba(255,255,255,0.2)',
  sidebarHover: 'rgba(255,255,255,0.06)',
  sidebarActiveText: '#ffffff',
  sidebarAccent:'#D9C98A',
  sidebarRule:  'rgba(255,255,255,0.08)',
  mobileHeaderBg: '#0a0a09',
  mobileHeaderInk: '#FFFFFF',
  headerBg:     'rgba(20,20,28,0.80)',
  headerBorder: 'rgba(255,255,255,0.08)',
  glassBg:      'rgba(28,28,38,0.98)',
  glassBorder:  'rgba(255,255,255,0.12)',
  glassSheen:   'rgba(255,255,255,0.06)',
  shadow:       'inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.35), 0 1px 4px rgba(0,0,0,0.20)',
  shadowMd:     '0 8px 32px rgba(0,0,0,0.45), 0 2px 8px rgba(0,0,0,0.25)',
  shadowLg:     '0 20px 60px rgba(0,0,0,0.55), 0 4px 16px rgba(0,0,0,0.30)',
  radius:       '18px',
  radiusSm:     '10px',
  radiusLg:     '20px',
  blur:         'blur(20px)',
  blurSm:       'blur(20px) saturate(160%)',
};

// ── STILI IN PROVA (Impostazioni → Aspetto → Stile) ──────────────
// "attuale" = vetro blu di oggi. Gli altri sovrascrivono solo alcune chiavi.
export const DESIGNS = [
  { id:'attuale', label:'Attuale', desc:'Vetro sfocato blu, menu nero con numeri' },
  { id:'chiaro',  label:'Pulito',  desc:'Superfici bianche nette, menu chiaro con icone' },
  { id:'navy',    label:'Brand',   desc:'Menu blu ASM con icone, card bianche' },
];
const SOLID_SHADOW_L = '0 1px 2px rgba(16,24,40,0.04), 0 2px 8px rgba(16,24,40,0.05)';
const DESIGN_OVERRIDES = {
  chiaro: {
    light: {
      bg:'#F4F5F7', surface:'#FFFFFF', surface2:'#F7F8FA', surface3:'#F4F5F7',
      ink:'#16181D', muted:'#6B7280',
      border:'rgba(16,24,40,0.08)', borderMd:'rgba(16,24,40,0.12)',
      sidebarBg:'#FFFFFF', sidebarText:'rgba(22,24,29,0.72)', sidebarActive:'rgba(19,49,92,0.08)',
      sidebarBorder:'rgba(16,24,40,0.08)', sidebarMuted:'rgba(22,24,29,0.45)', sidebarHover:'rgba(16,24,40,0.04)',
      sidebarActiveText:'#13315C', sidebarAccent:'#13315C', sidebarRule:'rgba(16,24,40,0.06)',
      mobileHeaderBg:'#FFFFFF', mobileHeaderInk:'#16181D',
      headerBg:'rgba(255,255,255,0.85)', headerBorder:'rgba(16,24,40,0.06)',
      glassBg:'#FFFFFF', glassBorder:'rgba(16,24,40,0.08)',
      shadow:SOLID_SHADOW_L, shadowMd:'0 4px 16px rgba(16,24,40,0.08), 0 1px 3px rgba(16,24,40,0.06)',
      radius:'14px', radiusLg:'16px',
    },
    dark: {
      bg:'#111214', surface:'#1A1B1E', surface2:'#212226', surface3:'#1A1B1E',
      sidebarBg:'#16171A', sidebarActive:'rgba(74,158,255,0.14)', sidebarActiveText:'#8ec1ff', sidebarAccent:'#4a9eff',
      mobileHeaderBg:'#16171A', headerBg:'rgba(22,23,26,0.88)', glassBg:'#1A1B1E',
      shadow:'0 1px 2px rgba(0,0,0,0.4)', radius:'14px', radiusLg:'16px',
    },
  },
  navy: {
    light: {
      bg:'#EEF1F6', surface:'#FFFFFF', surface2:'#F6F8FB', surface3:'#EEF1F6',
      border:'rgba(19,49,92,0.08)', borderMd:'rgba(19,49,92,0.14)',
      sidebarBg:'linear-gradient(180deg, #17396A 0%, #0F2647 100%)', sidebarText:'rgba(255,255,255,0.78)',
      sidebarActive:'rgba(255,255,255,0.14)', sidebarBorder:'rgba(255,255,255,0.08)', sidebarMuted:'rgba(255,255,255,0.45)',
      sidebarHover:'rgba(255,255,255,0.07)', sidebarRule:'rgba(255,255,255,0.10)',
      mobileHeaderBg:'#13315C',
      headerBg:'rgba(255,255,255,0.80)', headerBorder:'rgba(19,49,92,0.08)',
      glassBg:'#FFFFFF', glassBorder:'rgba(19,49,92,0.10)',
      shadow:'0 1px 2px rgba(19,49,92,0.05), 0 6px 20px rgba(19,49,92,0.07)',
      shadowMd:'0 10px 30px rgba(19,49,92,0.12), 0 2px 6px rgba(19,49,92,0.06)',
      radius:'20px', radiusLg:'22px',
    },
    dark: {
      sidebarBg:'linear-gradient(180deg, #102847 0%, #0a1830 100%)', mobileHeaderBg:'#102847',
      surface:'#161b24', surface2:'#1c2230', bg:'#0c1018', glassBg:'#161b24',
      radius:'20px', radiusLg:'22px',
    },
  },
};

export function getDesign() {
  const d = localStorage.getItem('asm-design');
  return DESIGN_OVERRIDES[d] ? d : 'attuale';
}
function applyDesign(d) {
  const html = document.documentElement;
  DESIGNS.forEach(x => html.classList.remove('design-' + x.id));
  html.classList.add('design-' + d);
}

// ── CONTEXT ───────────────────────────────────────────────────────
const ThemeContext = createContext({
  theme: 'light',
  T: LIGHT,
  isDark: false,
  setTheme: () => {},
  design: 'attuale',
  setDesign: () => {},
});

// ── APPLY THEME ───────────────────────────────────────────────────
function applyTheme(theme) {
  const html = document.documentElement;
  html.classList.remove('dark', 'light');

  if (theme === 'dark') {
    html.classList.add('dark');
  } else if (theme === 'light') {
    html.classList.add('light');
  } else {
    // system
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    html.classList.add(prefersDark ? 'dark' : 'light');
  }
}

export function initTheme() {
  // ?design=chiaro|navy|attuale nell'URL per provare uno stile al volo
  try {
    const q = new URLSearchParams(window.location.search).get('design');
    if (q && (DESIGN_OVERRIDES[q] || q === 'attuale')) localStorage.setItem('asm-design', q);
  } catch { /* noop */ }
  const saved = localStorage.getItem('asm-theme') || 'light';
  applyTheme(saved);
  applyDesign(getDesign());
}

// ── PROVIDER ──────────────────────────────────────────────────────
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(
    () => localStorage.getItem('asm-theme') || 'light'
  );

  // Risolvi se "system"
  const resolvedDark = theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const [design, setDesignState] = useState(getDesign);
  const ov = DESIGN_OVERRIDES[design]?.[resolvedDark ? 'dark' : 'light'];
  const T = ov ? { ...(resolvedDark ? DARK : LIGHT), ...ov } : (resolvedDark ? DARK : LIGHT);

  const setDesign = (d) => {
    setDesignState(d);
    localStorage.setItem('asm-design', d);
    applyDesign(d);
  };

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Ascolta cambiamenti sistema
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => { if (theme === 'system') applyTheme('system'); };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  const setTheme = (t) => {
    setThemeState(t);
    localStorage.setItem('asm-theme', t);
    applyTheme(t);
  };

  return (
    <ThemeContext.Provider value={{ theme, T, isDark: resolvedDark, setTheme, design, setDesign }}>
      {children}
    </ThemeContext.Provider>
  );
}

// ── HOOK ─────────────────────────────────────────────────────────
export function useTheme() {
  return useContext(ThemeContext);
}

export { LIGHT, DARK };
