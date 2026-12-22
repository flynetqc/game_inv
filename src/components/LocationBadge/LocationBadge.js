'use client';

import styles from './LocationBadge.module.css';

// Configuration centralisée des couleurs par lettre de bibliothèque (préfixe)
export const BOOKCASE_THEMES = {
  A: { color: '#7C3AED', bg: '#F3E8FF', border: '#DDD6FE', cellBg: 'rgba(124, 58, 237, 0.22)' },
  B: { color: '#2563EB', bg: '#DBEAFE', border: '#BFDBFE', cellBg: 'rgba(37, 99, 235, 0.22)' },
  C: { color: '#0D9488', bg: '#CCFBF1', border: '#99F6E4', cellBg: 'rgba(13, 148, 136, 0.22)' },
  D: { color: '#EA580C', bg: '#FFEDD5', border: '#FED7AA', cellBg: 'rgba(234, 88, 12, 0.22)' },
  E: { color: '#DB2777', bg: '#FCE7F3', border: '#FBCFE8', cellBg: 'rgba(219, 39, 119, 0.22)' },
};

// Thème neutre gris ardoise pour les emplacements nommés (Cards, Cube, Kallax, Bureau, etc.)
export const NEUTRAL_THEME = {
  color: '#475569',
  bg: '#F1F5F9',
  border: '#CBD5E1',
  cellBg: 'rgba(71, 85, 105, 0.2)',
};

// Configuration centralisée des dimensions de grille par bibliothèque (facile à ajuster)
export const BOOKCASE_GRIDS = {
  A: { cols: 2, rows: 3 },
  B: { cols: 2, rows: 3 },
  C: { cols: 2, rows: 4 },
  D: { cols: 2, rows: 3 },
};

/**
 * Analyse un libellé d'emplacement (ex. "A3", "C7", "Cards") et retourne
 * son thème visuel ainsi que la configuration de mini-grille CSS si applicable.
 */
export function parseLocationMeta(location) {
  const clean = typeof location === 'string' ? location.trim() : '';
  const match = clean.match(/^([A-Za-z])(\d+)$/);

  if (!match) {
    return {
      label: clean,
      isGrid: false,
      theme: NEUTRAL_THEME,
      letter: null,
      shelfNumber: null,
      cols: 0,
      rows: 0,
      totalCells: 0,
    };
  }

  const letter = match[1].toUpperCase();
  const shelfNumber = parseInt(match[2], 10);
  if (isNaN(shelfNumber) || shelfNumber < 1) {
    return {
      label: clean,
      isGrid: false,
      theme: NEUTRAL_THEME,
      letter: null,
      shelfNumber: null,
      cols: 0,
      rows: 0,
      totalCells: 0,
    };
  }

  const theme = BOOKCASE_THEMES[letter] || NEUTRAL_THEME;
  const preset = BOOKCASE_GRIDS[letter];
  const cols = preset?.cols || 2;
  const baseRows = preset?.rows || (shelfNumber <= 6 ? 3 : Math.ceil(shelfNumber / cols));
  // Auto-étend le nombre de rangées si un numéro dépasse la grille de base (ex. D7)
  const rows = Math.max(baseRows, Math.ceil(shelfNumber / cols));

  return {
    label: clean,
    isGrid: true,
    theme,
    letter,
    shelfNumber,
    cols,
    rows,
    totalCells: cols * rows,
  };
}

function ShelfIcon({ meta, size, active }) {
  if (!meta.isGrid) {
    return (
      <span
        className={`${styles.boxIcon} ${size === 'sm' ? styles.boxIconSm : styles.boxIconMd}`}
        style={{ color: active ? '#FFFFFF' : meta.theme.color }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 5.2 8 2.2l5.5 3v5.6l-5.5 3-5.5-3V5.2Z" />
          <path d="M2.5 5.2 8 8.2l5.5-3" />
          <path d="M8 8.2v5.6" />
        </svg>
      </span>
    );
  }

  const cells = Array.from({ length: meta.totalCells }, (_, index) => index + 1);
  const isCompact = size === 'sm';
  const isTall = meta.rows >= 4;
  const cellWidth = isCompact ? 6 : 8;
  const cellHeight = isCompact ? (isTall ? 3 : 4) : (isTall ? 4 : 5);
  const gap = isCompact ? 1.5 : 2;

  return (
    <span
      className={styles.shelfGrid}
      style={{
        gridTemplateColumns: `repeat(${meta.cols}, ${cellWidth}px)`,
        gridTemplateRows: `repeat(${meta.rows}, ${cellHeight}px)`,
        gap: `${gap}px`,
      }}
      aria-hidden="true"
    >
      {cells.map((cellNum) => {
        const isLit = cellNum === meta.shelfNumber;
        return (
          <span
            key={cellNum}
            className={styles.shelfCell}
            style={{
              backgroundColor: active
                ? isLit
                  ? '#FFFFFF'
                  : 'rgba(255, 255, 255, 0.32)'
                : isLit
                  ? meta.theme.color
                  : meta.theme.cellBg,
            }}
          />
        );
      })}
    </span>
  );
}

export default function LocationBadge({
  location,
  size = 'md',
  active = false,
  showEditIcon = false,
  iconOnly = false,
  onClick,
  title,
  className = '',
}) {
  const meta = parseLocationMeta(location);
  if (!meta.label && !iconOnly) return null;

  const isClickable = typeof onClick === 'function';

  const handleKeyDown = (e) => {
    if (!isClickable) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick(e);
    }
  };

  if (iconOnly) {
    return (
      <span
        className={`${styles.iconOnly} ${className}`}
        title={title}
        aria-hidden={title ? undefined : true}
      >
        <ShelfIcon meta={meta} size={size} active={active} />
      </span>
    );
  }

  const badgeStyle = active
    ? {
        backgroundColor: meta.theme.color,
        borderColor: meta.theme.color,
        color: '#FFFFFF',
        boxShadow: `0 2px 6px ${meta.theme.cellBg}`,
      }
    : {
        backgroundColor: meta.theme.bg,
        borderColor: meta.theme.border,
        color: meta.theme.color,
      };

  return (
    <span
      className={`${styles.badge} ${size === 'sm' ? styles.sm : styles.md} ${
        isClickable ? styles.clickable : ''
      } ${className}`}
      style={badgeStyle}
      onClick={onClick}
      onKeyDown={isClickable ? handleKeyDown : undefined}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      title={title}
    >
      <ShelfIcon meta={meta} size={size} active={active} />
      <span className={styles.label}>{meta.label}</span>
      {showEditIcon && (
        <span className={styles.editIcon} aria-hidden="true">
          ✏️
        </span>
      )}
    </span>
  );
}
