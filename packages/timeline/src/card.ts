import type { LaunchCard } from './types.js';

export function createScheduledCardEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.setAttribute('data-timeline-card', '');
  el.style.cssText = [
    'display:none',
    'position:absolute',
    'right:16px',
    'top:16px',
    'z-index:2',
    'max-width:280px',
    'padding:12px 14px',
    'background:#121722',
    'color:#d1d5db',
    'font:13px/1.4 system-ui,sans-serif',
    'border:1px solid #2a3142',
    'border-radius:6px',
    'box-shadow:0 8px 24px rgba(0,0,0,.4)',
  ].join(';');
  return el;
}

export function renderScheduledCard(
  el: HTMLElement,
  card: LaunchCard | null,
): void {
  if (!card) {
    el.style.display = 'none';
    el.replaceChildren();
    return;
  }

  const sources =
    card.sources.length === 0
      ? '<p style="margin:8px 0 0;opacity:.7">No sources attached.</p>'
      : `<ul style="margin:8px 0 0;padding-left:18px">${card.sources
          .map(
            (s) =>
              `<li><a href="${escapeAttr(s.url)}" style="color:#93c5fd">${escapeHtml(s.title)}</a></li>`,
          )
          .join('')}</ul>`;

  const kicker = card.greyed ? 'Scheduled' : 'Flight';
  el.style.display = 'block';
  el.innerHTML = [
    `<div style="font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#9ca3af">${escapeHtml(kicker)}</div>`,
    `<div style="font-weight:600;color:#f3f4f6;margin-top:4px">${escapeHtml(card.name)}</div>`,
    `<div style="margin-top:6px">${escapeHtml(card.vehicleFamily)} · ${escapeHtml(card.caption)}</div>`,
    `<div style="margin-top:2px;opacity:.8">NET ${escapeHtml(card.net)}</div>`,
    `<div style="margin-top:10px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#9ca3af">Sources</div>`,
    sources,
  ].join('');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replaceAll("'", '&#39;');
}
