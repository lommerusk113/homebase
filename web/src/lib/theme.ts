/** The theme presets (colours live in public/styles.css under :root[data-theme=<id>]); swatches are for the picker: header, surface, brand. */
export const THEMES = [
    { id: 'charcoal', label: 'Charcoal', swatch: ['#1A1D21', '#1F2226', '#4FB3E0'], themeColor: '#1A1D21' },
    { id: 'aubergine', label: 'Aubergine', swatch: ['#3F0E40', '#2A1530', '#5CBDE8'], themeColor: '#3F0E40' },
    { id: 'midnight', label: 'Midnight', swatch: ['#0B1220', '#101A2B', '#6CB6FF'], themeColor: '#0B1220' },
    { id: 'forest', label: 'Forest', swatch: ['#141A17', '#18201C', '#6FD0BC'], themeColor: '#141A17' },
    { id: 'light', label: 'Light', swatch: ['#FFFFFF', '#FFFFFF', '#0C4F85'], themeColor: '#FFFFFF' }
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export const DEFAULT_THEME: ThemeId = 'charcoal';

export const themeById = (id: string | null | undefined) => THEMES.find(t => t.id === id) ?? THEMES[0];
